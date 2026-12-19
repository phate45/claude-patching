# The mods' release choreography. A new CC version flows through here:
#
#     just status          1  npm has a version the fleet is not on
#     just fetch           pristine binary into upstream/<v>/claude
#     just check           0  every rule held and the mods ran a turn: versions/<v>/check.json
#     (fix rules, commit + push)   fleet-ready now answers <v>
#     just release         tag the verified commit, stage release/<v>/ (binary + mods.tar)
#     just artifact        the staged dir the fleet delivers from
#
# EXIT CODES ARE THE INTERFACE, following the fleet's convention:
#   0  ok            2  could not ask (network, missing input) — never "fine"
#   1  action needed
#
# upstream/ holds pristine binaries, never written after `fetch`; release/ holds
# staged releases. Both are gitignored.

# NOT `bash -uc`: nounset during rc sourcing breaks on hosts whose /etc/bashrc
# reads unset variables. Recipes set their own flags once startup is done.
set shell := ["bash", "-c"]

package := "@anthropic-ai/claude-code"
platform_package := "@anthropic-ai/claude-code-linux-x64"
repo := "phate45/claude-patching"

[private]
default:
    @just --list

# --- reading -------------------------------------------------------------

# Newest CC version whose mods passed a full check on cached origin/master (fleet probe contract).
fleet-ready tool:
    @scripts/fleet-ready.sh {{quote(tool)}}

# The only network read besides `fetch`. Compares npm's latest against what the
# fleet may roll out, so it answers "is there checking to do".
[doc("Is there a CC version the fleet is not on? 0 current, 1 update available, 2 could not ask")]
status:
    #!/usr/bin/env bash
    set -uo pipefail
    latest=$(npm view {{ package }} version 2>/dev/null) || { echo "could not reach npm" >&2; exit 2; }
    ready=$(just fleet-ready claude 2>/dev/null) || ready=none
    if [ "$latest" = "$ready" ]; then echo "current: $ready (latest)"; exit 0; fi
    echo "update available: $ready -> $latest"
    if [ -x "upstream/$latest/claude" ]; then echo "fetched: upstream/$latest/claude"; fi
    exit 1

# The staged release the fleet delivers: release/<v>/ holding the verified stock
# binary, the mods as `git archive <tag> mods`, SHA256SUMS and the tag. Read-only.
# Stale (exit 1) when mods/ on origin moved past the newest tag, so the fleet never
# delivers an older set than the one that was verified.
[doc("Print the ready version's staged release dir. 0 ok, 1 stale (release again), 2 not released or not staged")]
artifact:
    #!/usr/bin/env bash
    set -uo pipefail
    export GIT_OPTIONAL_LOCKS=0
    v=$(just fleet-ready claude) || exit 2
    tag=$(git tag --list "cc-$v-*" --sort=-creatordate | head -1)
    [ -n "$tag" ] || { echo "no release for $v; run \`just release\`" >&2; exit 2; }
    dir="release/$v"
    for f in claude mods.tar SHA256SUMS tag; do
        [ -f "$dir/$f" ] || { echo "$dir/$f missing; run \`just release\`" >&2; exit 2; }
    done
    [ "$(cat "$dir/tag")" = "$tag" ] || { echo "$dir is staged from $(cat "$dir/tag"), not $tag; run \`just release\`" >&2; exit 2; }
    (cd "$dir" && sha256sum --quiet -c SHA256SUMS) >&2 || { echo "$dir does not match its SHA256SUMS" >&2; exit 2; }
    git diff --quiet "$tag" refs/remotes/origin/master -- mods \
        || { echo "mods changed on origin since $tag; run \`just release\`" >&2; exit 1; }
    realpath "$dir"

# The same release as a GitHub tarball, for installing the mods without the fleet
# (a chezmoi `archive` external; see README).
[doc("Print the ready version's mods tarball URL. 0 ok, 1 stale (release again), 2 no release")]
artifact-url:
    #!/usr/bin/env bash
    set -uo pipefail
    export GIT_OPTIONAL_LOCKS=0
    v=$(just fleet-ready claude) || exit 2
    tag=$(git tag --list "cc-$v-*" --sort=-creatordate | head -1)
    [ -n "$tag" ] || { echo "no release for $v; run \`just release\`" >&2; exit 2; }
    git diff --quiet "$tag" refs/remotes/origin/master -- mods \
        || { echo "mods changed on origin since $tag; run \`just release\`" >&2; exit 1; }
    echo "https://github.com/{{ repo }}/archive/refs/tags/$tag.tar.gz"

# --- preparing -------------------------------------------------------------

# The npm platform package is the source because it is versioned, immutable and
# integrity-checked: `npm pack` verifies the tarball against the registry's
# sha512 before it lands. Its `claude` is the same Bun ELF the native installer ships.
[doc("Download the pristine CC binary for a version (default: npm latest) into upstream/<v>/. 0 ok, 2 could not fetch")]
fetch version="":
    #!/usr/bin/env bash
    set -uo pipefail
    v="{{ version }}"
    if [ -z "$v" ]; then
        v=$(npm view {{ package }} version 2>/dev/null) || { echo "could not reach npm" >&2; exit 2; }
    fi
    [[ $v =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "not a bare version: $v" >&2; exit 2; }
    dest="upstream/$v"
    if [ -x "$dest/claude" ]; then echo "$dest/claude"; exit 0; fi
    work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    npm pack --json --pack-destination "$work" "{{ platform_package }}@$v" > "$work/pack.json" 2>/dev/null \
        || { echo "could not fetch {{ platform_package }}@$v" >&2; exit 2; }
    tar xzf "$work"/*.tgz -C "$work" package/claude || { echo "tarball holds no claude binary" >&2; exit 2; }
    mkdir -p "$dest"
    install -m 0555 "$work/package/claude" "$dest/claude"
    jq '.[0] | {name, version, integrity, shasum}' "$work/pack.json" > "$dest/pack.json"
    echo "$dest/claude"

# Newest fetched version, the default for check.
[private]
fetched:
    #!/usr/bin/env bash
    set -uo pipefail
    v=$(ls -1 upstream 2>/dev/null | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1)
    [ -n "$v" ] || { echo "nothing fetched; run \`just fetch\`" >&2; exit 2; }
    echo "$v"

# --- checking --------------------------------------------------------------

# The gate. One interactive turn of the pristine binary without and with the
# mods, captured through a local proxy; every prompt-trim rule must match the
# stock request and be gone from the modded one, and the mods must load and
# answer. Writes versions/<v>/{baseline,modded}.md and check.json, which is what
# fleet-ready reads once pushed. Uses the fleet setup-token and tmux.
[doc("Gate the mods against upstream/<v>. 0 pass, 1 fail, 2 could not run")]
check version="":
    #!/usr/bin/env bash
    set -uo pipefail
    v="{{ version }}"; [ -n "$v" ] || v=$(just fetched) || exit 2
    bun harness/check.ts "$v"

# The mods' own logic, offline: no binary, no network.
[doc("Unit tests for the mods' pure helpers. 0 pass, 1 fail")]
test:
    @bun test ./tests

# Hermetic experiments for writing and fixing mods: `just kit run <v> [--fleet] [--capture <dir>]
# [--cwd <dir>] [-- <claude args>]` or `just kit api <nouns>`. Usage in harness/kit.ts.
[doc("Run a pristine binary hermetically, or summarise the mods API. Exit is the run's own")]
[positional-arguments]
kit *args:
    @bun harness/kit.ts "$@"

# --- releasing -------------------------------------------------------------

# Tags the pushed commit whose check made <v> ready, then stages release/<v>/ from
# that tag. The newest cc-<v>-* tag is reused while mods/ is unchanged since it, so
# re-running restores a pruned release/ without minting a tag; a mods change adds a
# tag (it carries the commit) and never moves one. Staging builds in a temp dir and
# renames it into place, so a half-staged release/<v> is never visible.
[doc("Tag the ready version's release and stage release/<v>/. 0 ok, 2 could not release")]
release:
    #!/usr/bin/env bash
    set -uo pipefail
    [ -z "$(git status --porcelain)" ] || { echo "working tree is dirty; refusing to release" >&2; exit 2; }
    git fetch -q origin || { echo "could not reach origin" >&2; exit 2; }
    head=$(git rev-parse HEAD)
    [ "$head" = "$(git rev-parse refs/remotes/origin/master)" ] || { echo "HEAD is not origin/master; push first" >&2; exit 2; }
    v=$(just fleet-ready claude) || { echo "no ready version on origin/master" >&2; exit 2; }
    [ -x "upstream/$v/claude" ] || { echo "run \`just fetch $v\`" >&2; exit 2; }
    tag=$(git tag --list "cc-$v-*" --sort=-creatordate | head -1)
    if [ -z "$tag" ] || ! git diff --quiet "$tag" "$head" -- mods; then
        tag="cc-$v-$(git rev-parse --short=7 "$head")"
        git tag "$tag" "$head" || { echo "could not create $tag" >&2; exit 2; }
        git push -q origin "$tag" || { git tag -d "$tag" >/dev/null; echo "could not push $tag" >&2; exit 2; }
    fi
    mkdir -p release
    stage=$(mktemp -d "release/.stage-$v-XXXXXX") || exit 2
    trap 'rm -rf "$stage"' EXIT
    cp "upstream/$v/claude" "$stage/claude" \
        && git archive -o "$stage/mods.tar" "$tag" mods \
        && (cd "$stage" && sha256sum claude mods.tar > SHA256SUMS) \
        && echo "$tag" > "$stage/tag" \
        || { echo "could not stage release/$v" >&2; exit 2; }
    chmod 0755 "$stage"
    dest="release/$v"
    if [ -e "$dest" ]; then
        old=$(mktemp -d "release/.old-$v-XXXXXX") && mv "$dest" "$old/" || { echo "could not move aside $dest" >&2; exit 2; }
    fi
    if ! mv "$stage" "$dest"; then
        [ -n "${old:-}" ] && mv "$old/$v" "$dest"
        echo "could not move $stage into place" >&2; exit 2
    fi
    trap - EXIT
    [ -n "${old:-}" ] && rm -rf "$old"
    echo "$tag -> $(realpath "$dest")"
