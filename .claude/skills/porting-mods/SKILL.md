---
name: porting-mods
description: Bring the mods to a new Claude Code version so the fleet may roll it out. Use when a new CC version dropped, `just status` reports an update, or `just check` fails.
---

# Porting the mods to a new CC version

A port is done when `just check <v>` passes, its `versions/<v>/` is pushed, and `just release` has tagged and staged it. Every step below ends on that kind of observable state.

## 1. Fetch and gate

```bash
just status          # 1 = update available, prints the version
just fetch           # pristine binary -> upstream/<v>/claude
just check           # one interactive turn, stock and modded; exit 1 lists FAIL lines
```

Done when you hold the FAIL list (or a PASS). `versions/<v>/baseline.md` is the stock request as the model receives it, `modded.md` the same with the mods; both are what you work from.

## 2. Fix every failure

Each FAIL names one check:

- **`<rule id>: find not in the stock request`**: upstream rewrote or removed the text the rule targets. Find the new wording in `baseline.md` (grep a phrase that survived). If the passage still exists, re-anchor the rule's `find` on the new stock text, byte-exact, and keep the intent of its `replace`. If the passage is gone, delete the rule. Either way, record which in the commit message.
- **`<rule id>: find still in the modded request`**: the rule's hook never saw that text. The text lives on a surface `prompt-trim` does not rewrite yet; find which one in `modded.md` (system section, tool description, attachment, system-role message), look up the event that carries it (`just kit api prompt,tool`), and confirm with a probe run (CLAUDE.md, *Mods gotchas*).
- **`mods-load`**: a module was refused at load; the reason is CC's own message. Usually the `$` rule (see CLAUDE.md, *Mods gotchas*) or an API change.
- **`modded-turn`**: the turn did not answer; the pane tail is in the reason.

Rules live in `mods/prompt-trim/hooks/rules.ts`: a `find` must be stock text of the version under check, as it appears in `baseline.md`. Strings replace every occurrence; use a RegExp only where the text carries per-machine or per-release values (paths, model IDs).

Done when `just check` prints PASS and `just test` passes.

## 3. Look for new trims

Diff the new baseline against the previous version's to see what upstream added:

```bash
git diff --no-index versions/<prev>/baseline.md versions/<v>/baseline.md
```

The noise floor: the built-in easel mod sometimes registers its tools before the first request and sometimes after, so its lines come and go between runs. Upstream's own account of prompt changes is in the [claude-code-system-prompts](https://github.com/Piebald-AI/claude-code-system-prompts) catalog and the [real changelog](https://github.com/Piebald-AI/real-claude-code-changelog); both trail a release by a day or two. Propose new rules to Mark rather than adding them unasked.

## 4. Ship

```bash
git add versions/<v> mods && git commit && git push   # fleet-ready now answers <v>
just release                                          # tags origin/master cc-<v>-<sha7>, stages release/<v>/
just artifact                                         # the staged dir the fleet delivers from
```

Done when `just artifact` prints `release/<v>` and exits 0. Then write the work log.
