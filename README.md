# Claude Code Patches

Minimal patches for Claude Code, supporting both installation methods:
- **bare** — pnpm/npm install. Since 2.1.117 this ships a wrapper package that downloads a platform-specific Bun ELF via optional dependencies; postinstall hardlinks it to `bin/claude.exe`. Pre-2.1.117 bare installs (standalone `cli.js`) are still supported.
- **native** — Bun-compiled binary (`~/.local/bin/claude`).

Both install types now share the same patching pipeline: extract the JS payload from the Bun overlay, apply patches, repack the binary.

Inspired by [tweakcc](https://github.com/Piebald-AI/tweakcc), but lighter — just the adjustments I want. Use at your own peril.

For supported CC versions, see the [patches](./patches/) folder.

**Runtime:** Node.js 22+ (or [Bun](https://bun.sh)). Node < 25 may need `--experimental-strip-types`.

## Quick Start

Requires [just](https://just.systems), `jq` and `npm`. Run `just` to list recipes; each one documents its exit codes.

```bash
git clone https://github.com/phaete/claude-patching.git
cd claude-patching
npm install                 # node-lief dependency

just status                 # is there a CC version newer than the last patched one?
just fetch                  # pristine linux-x64 binary from npm -> upstream/<v>/claude
just port                   # setup + init + pattern check; exit 3 lists broken patches
just check                  # full gate; writes patches/<v>/check.json on success
git commit && git push      # `just fleet-ready claude` now answers <v>
just build                  # patched binary -> release/<v>/claude (+ sha256, manifest)
just smoke                  # run the artifact: version, embedded patches, one headless turn
```

The recipes never write to a live installation. They patch a pristine copy fetched from npm and write the result to `release/`. Install that binary however you like, e.g. symlink it as `~/.local/bin/claude`. `just live` reports the live installs' versions and patch state without modifying them.

### Deprecated: patching the live installation

The original flow patches the running install in place. It still works, but fails with `ETXTBSY` while any Claude session holds the binary open, and is due to be removed:

```bash
node claude-patching.js --status       # detect installations, show versions
node claude-patching.js --check        # dry run — verify all patches match
node claude-patching.js --apply        # apply patches in place
node claude-patching.js --native --check   # if both bare and native installs exist
```

## Patches

### Token & Context Savings

| Patch | Effect |
|-------|--------|
| **prompt-slim** | Condenses verbose system prompt text (tool descriptions, examples, instructions) via 67 find/replace patches. Includes a Karpathy-style restructure (`work-principles`, `section-rename`, `null-executing-actions`) that replaces the scattered `# Doing tasks` bullet-soup plus the 2.8KB `# Executing actions with care` monologue with a unified `# How you work` section organized around four principles: *Think before coding*, *Simplicity first*, *Surgical changes*, *Verify before declaring done*. Subsumes the prior ant-* custom patches. Since 2.1.154 also includes six `lean-*` pairs targeting opus-4-8's separate lean system prompt code path (`oXz` Harness block, `mXz` action_caution, `Y0_` TodoWrite, lean Read/Write/Edit descriptions) — same engine, different target strings. |
| **system-reminders** | Removes the malware warning injected after every file read (~70 tokens each) and condenses the task/file-modification reminders (~500+ → ~25 tokens per event). Since 2.1.330 only the task-tool nag is dropped; the app-managed task-list reminders (`statusKeeper` "app"/"claude") pass through. Configurable per-reminder: `remove`, `concise`, or `keep`. |
| **quiet-notifications** | Suppresses duplicate background agent notifications when `TaskOutput` has already read the output. Prevents redundant content accumulating in long sessions with heavy agent use. |
| **trim-context-bloat** | Removes three noisy fields from the system-prompt assembly: `userEmail` (rarely load-bearing; gitStatus already carries the user's name), `currentDate` (redundant when a `UserPromptSubmit` hook supplies live temporal grounding and goes stale across midnight), and the Claude model-family marketing paragraph (only relevant when building Claude apps inside a session). Nulls the paragraph into the existing `.filter((M) => M !== null)`, strips the two user-context fields from their return object. |
| **hook-envelope-strip** | Rewrites the `hook_success` attachment template from `` `${hookName} hook success: ${content}` `` to just `` `${content}` ``. Scope is naturally narrow — the renderer is already gated to fire only for `SessionStart`, `UserPromptSubmit`, and `UserPromptExpansion`, so tool-phase and permission hooks are untouched. Hook payloads tend to be self-labeled (`Temporal grounding: ...`), and the envelope only adds harness plumbing that blurs into the surrounding system-reminder noise. |
| **env-block-trim** | Drops three lines from the `# Environment` preamble across all builder sites. `Platform: ${...}` is a strict subset of the adjacent `OS Version` line. The `Shell: $SHELL` line is actively misleading — the Bash tool's persistent-shell selector (`ab5()`) only ever resolves bash/zsh, falling back to a PATH scan when `$SHELL` is exotic, so a fish/nu login shell reported e.g. `Shell: /usr/bin/fish` while the executor ran bash, making the model write fish syntax the tool rejected. The Bash tool is Bash. The `Claude Code is available as a CLI ... IDE extensions (VS Code, JetBrains)` line is static filler. Empty-string replacements preserve the element-separator commas. |

### Display & UX

| Patch | Effect |
|-------|--------|
| **thinking-visibility** | Shows thinking/reasoning blocks inline in the TUI. Normally only visible in transcript mode (Ctrl+O). |
| **thinking-display-summarized** | Opts back into summarized thinking text on Opus 4.7. Starting with 4.7, the Anthropic API omits `thinking` block content by default — blocks arrive empty unless the caller sends `thinking.display: "summarized"`. CC doesn't wire that field up anywhere, so this patch injects it as the request-builder default. No-op on 4.6 and older (already summarized by default). Without this, the `thinking-visibility` patch renders empty blocks on 4.7. |
| **thinking-no-fold** | Stops the transcript grouper from folding thinking blocks into the adjacent `collapsed_read_search` tool group. 2.1.153 added that fold unconditionally on every render, which caused thinking to display as a "Thought for Ns · ctrl+o to expand" pill instead of the full inline reasoning — the live-streamed thinking would flash in for a moment and then collapse as the static transcript snapshot took over. The patch flushes the in-progress group and pushes the thinking message as its own top-level entry, so the normal `case "thinking"` render path takes over (and `thinking-visibility` keeps it expanded). |
| **no-collapse-reads** | Prevents consecutive Read/Grep/Glob calls from collapsing into a single summary line. Each tool call displays individually. |
| **read-summary** | Shows offset/limit info in the compact Read display: `Read(file.js · lines 200-229)` instead of just `Read(file.js)`. |
| **spinner** | Custom spinner animation. Configurable character sequence and animation mode at the top of the patch file. |
| **toolsearch-visibility** | Makes ToolSearch tool calls visible in the TUI. CC 2.1.71 suppressed all rendering — this restores it: `ToolSearch(select:WebFetch)` / `Loaded 1 tool`. Useful for spotting which deferred tools are being loaded across sessions. |
| **keyword-highlights** | Adds keyword-based highlighting built on the `ultrathink` shimmer implementation, plus inline `` `code` `` spans and markdown formatting (`**bold**`, `*italic*` / `_italic_`, `~~strikethrough~~`). Code spans get a distinct color; markdown gets native text effects. All styles coexist with keywords (keywords take priority, formatting clips around them). Uses alnum-only word boundaries so `snake_case` identifiers don't trigger. |
| **code-blocks** | Renders fenced code blocks in user messages with hljs syntax highlighting. Explicit language tags (`` ```js ``) use the specified language; untagged blocks get auto-detection. Dim ``` fences frame the highlighted content. |
| **auto-color** | Auto-assigns every plain session a stable random session color at startup, so concurrent sessions are visually distinguishable without manually running `/color`. Hooks the banner consumer (`Mu8`/useSwarmBanner), not the init path: the cold-launch `standaloneAgentContext` is built in `main.tsx` via `initialState` and never flows through the `UC$` constructor, so patching that constructor is a no-op at startup. Instead it replaces the banner hook's terminal `return null` — reached only by genuinely plain sessions (teammate, swarm, named-agent, and `--agent` all return earlier) — with a banner carrying a random palette color, memoized once on `globalThis.__autoColorBanner` so it stays stable across re-renders. In-memory only (not persisted to the session log); a resumed session that ran `/color` keeps its stored color since the standalone branch returns before the hook. |
| **mode-cycle-order** | Reorders the `shift+tab` permission-mode cycle so `auto` leads and `bypassPermissions` is one press away from it: `auto → bypassPermissions → acceptEdits → plan → default → auto` (stock: `default → acceptEdits → plan → bypassPermissions → auto → default`). Built for running `auto` as the default mode and dropping to bypass when the classifier misbehaves. The forward cycle is driven by a single next-mode function; stock has no `auto` case (it falls through to `default`), so the patch adds one. The bypass and auto-mode gate helpers are captured rather than hardcoded and move with their modes: without auto, `default` steps to `bypassPermissions`; without bypass, `auto` and `default` step to `acceptEdits`. `dontAsk` is untouched, and there is no reverse-cycle counterpart. |

### Behavioral

| Patch | Effect |
|-------|--------|
| **feature-flag-toggles** | Force-disables (since 2.1.260) the cron tool family (`CronCreate`/`CronDelete`/`CronList` + `/loop`) by hard-off'ing the `tengu_kairos_cron` gate — the tools never register. This replaces the retired **cron-visibility** patch (cron went unused; hiding it beats surfacing it). Previously also toggled `tengu_edit_minimalanchor_jrn` (removed 2.1.330), `tengu_session_memory` (retired 2.1.133), `tengu_sm_compact` (gate removed 2.1.92), `tengu_maple_forge_w8k` (removed 2.1.97). See `patches/2.1.330/js-patches/patch-feature-flag-toggles.js` for the current enable/disable lists and `patches/2.1.133/...` for the full retired-flags history. |
| **disable-bundled-skills** | Disables *bundled* skills at registration time so they never reach the command registry — gone from both the model's `skill_listing` context and the `/slash` surface. Injects a name-blocklist guard at the top of the bundled-skill registrar `Mz()`, before the registry push. Config via `CLAUDE_CODE_DISABLED_BUNDLED_SKILLS` (comma-separated bundled skill names), parsed once per session; sentinel `*` disables **all** bundled skills. Example: `CLAUDE_CODE_DISABLED_BUNDLED_SKILLS='claude-api,design-sync,debug' claude`. Bundled-only and permanent (per invocation) — the heavy lever for built-in clutter you never want. Supersedes the old `disable-claude-api-skill` (just list `claude-api`). |
| **disable-skills** | Session/profile skill filter — disables **any** skill (bundled, project, user, or plugin) by name for the current session *without* unregistering it. Filters three lists: the `skill_listing` attachment the model reads, the `/slash` command list, and (since 2.1.302) the Skill tool's own lookup list, so a disabled skill is refused with `Unknown skill` even when the model knows its name from CLAUDE.md or docs. Before 2.1.302 it was hidden but still invocable. Config via `CLAUDE_CODE_DISABLED_SKILLS` (comma-separated), parsed once per session. The "Claude Code Profiles" lever — flip per project/session: an implementation session can drop `code-review` from context while a review session keeps it. Example: `CLAUDE_CODE_DISABLED_SKILLS='code-review,security-review,deep-research' claude`. Filters by command name, so it can also hide built-in slash commands; an unknown name silently no-ops. It does not stop the model reading the skill's `SKILL.md` with Read and following it by hand. |
| **prefer-project-skills** | Inverts personal-over-project skill precedence **per name**. CC's "personal beats project" rule is list order only: the skill-dir loader spreads user skills before project ones and every consumer (slash lookup, `skill_listing`) takes the first name match. The patch drops a user skill from the loader's merged list when its name is listed in `CLAUDE_CODE_PREFER_PROJECT_SKILLS` (comma-separated, `*` for every collision) **and** a project or `--add-dir` skill with that name exists, so the project skill is the only one left. Managed/policy skills keep top precedence; legacy `.claude/commands` are untouched. Each drop logs to `--debug`. Example: `CLAUDE_CODE_PREFER_PROJECT_SKILLS='deploy,review' claude`. |
| **flag-env-override** | Patches the GrowthBook feature flag system to read overrides from `CLAUDE_CODE_FLAG_OVERRIDES` env var. Any flag in the JSON map bypasses server-side evaluation entirely. Example: `CLAUDE_CODE_FLAG_OVERRIDES='{"tengu_kairos_cron":true}' claude` enables the hidden `/loop` scheduling command. Since 2.1.209 CC ships its own env-override mechanism (`CLAUDE_INTERNAL_FC_OVERRIDES`) gated behind `USER_TYPE==="ant"` — dead-code-eliminated to an early return in public builds; the patch un-gates it and honors both env var names. |
| **explore-haiku** | Pins the built-in **Explore** search agent back to the `haiku` model. CC 2.1.198 changed Explore to inherit the main session's model (capped at opus) instead of running on haiku — expensive and pointless for a read-only search agent that fans out over files and reports back rather than reasoning. Flips the `model:"inherit"` in the `agentType:"Explore"` definition to `model:"haiku"`; other `model:"inherit"` sites (default subagent, etc.) are untouched. `CLAUDE_CODE_SUBAGENT_MODEL` still overrides globally if set. Since 2.1.293 the `haiku` alias resolves to Haiku 5.5 on the Anthropic API (Haiku 4.5 on Bedrock/Vertex/Foundry), which takes the lean system-prompt arm. |
| **subagent-nesting** | Gates sub-agent nesting (subagents spawning their own subagents, up to 5 levels deep — added upstream) behind an opt-in env var, **default off**. Replaces the hardcoded depth cap (`KFr=5`) with `process.env.CLAUDE_CODE_NESTED_SUBAGENTS ? 5 : 1`, so by default the main session spawns subagents freely but any subagent (depth ≥ 1) hits CC's own `subagent_depth_cap` guard and cannot nest. Set `CLAUDE_CODE_NESTED_SUBAGENTS=1` to restore 5-deep nesting. Gates at the spawn point, not the tool list — a nested subagent that attempts a spawn gets the sanctioned cap error rather than never seeing the Agent tool. |
| **quiet-subagent-waits** | Stops a background subagent from notifying the main thread while it waits on its own background work. Upstream parks a subagent silently when it waits on a child *agent*, but one waiting on its own auto-backgrounded Bash sends an interim "has not reported yet" task-notification every time it ends its turn to wait. The patch parks on the wider keepalive predicate (`agent:`, `bash:`, `workflow:`), so the main thread hears nothing until the subagent finishes; the Bash completion still wakes the subagent. It also drops the "report was delivered to you as a message … not repeated here" notification that follows a successful `SubagentHandback`. Flagged (auto-mode security warning) and withheld (no report) handbacks still notify. |
| **turn-timestamp** | Shows the turn-end time as a local `[YYYY-MM-DD HH:MM:SS]` stamp on the status line above the input box: `Baked for 2m 17s · done [2026-08-05 13:22:01]`. Since 2.1.246 CC renders `· done 6:05 PM` natively from the `turn_duration` message's ISO `.timestamp`; the patch swaps the locale-time reformat for an inline local-time formatter (DST-aware). Since 2.1.284 it also appends the same stamp to the "Waiting for N background agent(s) to finish" variant of that row, which natively shows no time at all. Variables captured, never hardcoded. |
| **tool-defer-whitelist** | Injects a whitelist check at the top of `isDeferredTool()`, ahead of all built-in logic including the MCP gate. Tools named in `CLAUDE_CODE_IMMEDIATE_TOOLS` (comma-separated) become immediately available instead of deferred behind ToolSearch. Example: `CLAUDE_CODE_IMMEDIATE_TOOLS='AskUserQuestion,WebFetch' claude`. |
| **abbreviations** | Fish-style abbreviation expansion for the input line. Two modes: **exact match** splits on the first separator (space, `.`, `,`, `;`) and preserves trailing args (`gs .` → `git status .`); **regex match** uses keys starting with `/` as patterns with `$1` capture group interpolation, appending any text after the match (`rw 22 check auth` → `Review MR 22. check auth`). Config via `CLAUDE_CODE_ABBREVIATIONS` env var (JSON object), parsed once per session. Example: `CLAUDE_CODE_ABBREVIATIONS='{"gs":"git status","/^rw (\\d+)":"Review MR $1."}' claude`. |
| **worktree-dedup** | Content-based nearest-wins deduplication for auto-injected instruction files (`CLAUDE.md`, `.claude/rules/*.md`). When a file is `Read` inside a nested directory tree — git worktrees, monorepos, vendored configs — Claude walks every ancestor's `.claude/rules/` and injects each match. Without this patch, identical rule files at multiple levels all land in context (the built-in path-based dedup misses them because their absolute paths differ). The patch applies a post-pass at two sites: `qW` (session-start memory load) and `uD4` (Read-time injection), walking the assembled file array in reverse and dropping duplicate `.content` strings. Reverse order means the *last* push — the copy closest to the Read target / cwd — wins, so worktree-local edits aren't shadowed by outer copies. Covers both unconditional (no-glob) and conditional (scoped) rules, which CC loads via separate code paths. |
| **expressive-tone** | *(prompt patch)* Replaces the blunt "short and concise" brevity directive with natural expression guidance. |
| **natural-emojis** | *(prompt patch)* Replaces the blanket emoji ban with "Use emojis naturally to enhance communication." |
| **doing-tasks-intro** | *(prompt patch)* Rewrites the verbose "For software engineering tasks..." intro into a single tight sentence. |
| **task-usage-notes** | *(prompt patch)* Compresses the Agent tool's "When NOT to use" block, usage notes, and examples (~4KB → ~0.5KB). Keeps a condensed when-not summary, essential usage guidance, and the SendMessage resume note. Includes explicit guidance against reading background agent output files directly. |
| **ant-comment-discipline** | *(prompt patch)* Injects Anthropic's internal comment-writing rules: default to no comments, only annotate non-obvious "why", don't explain what code does, don't remove existing comments unless removing the code. |
| **ant-misconception-callout** | *(prompt patch)* Injects the ant-only misconception/adjacent-bug callout: "If you notice the user's request is based on a misconception, or spot a bug adjacent to what they asked about, say so." |
| **ant-faithful-outcomes** | *(prompt patch)* Injects ant-only faithful outcome reporting: never claim tests pass when output shows failures, never suppress failing checks, don't hedge confirmed results. |
| **communicating-with-user** | *(prompt patch)* Replaces the generic "Output efficiency" section with Anthropic's internal "Communicating with the user" guidance — flowing prose, no semantic backtracking, inverted pyramid structure, match depth to reader expertise. |
| **help-guide-agent** | *(prompt patch)* Appends guidance to dispatch a `claude-code-guide` agent for questions about Claude Code features, capabilities, or configuration. |

### Retired / Dormant

| Patch | Status |
|-------|--------|
| **thinking-style** | Redundant — CC's default style already matches what this patched for. |
| **auto-memory** | Retired — evolved into feature-flag-toggles after `tengu_oboe` graduated to always-on in 2.1.59. |
| **resume-cache-fix** | Retired in 2.1.90 — Anthropic fixed natively (added `deferred_tools_delta`, `mcp_instructions_delta`, `agent_listing_delta`, and `companion_intro` to the `isLoggableMessage` allow-list). |
| **ghostty-term** | Retired in 2.1.330 — CC returns truecolor for `xterm-ghostty` (and `wezterm`) natively. |
| **buddy-salt** | Retired in 2.1.97 — companion system rewritten with crypto-based random name generator for session files, hardcoded salt removed. |

## After CC Updates (deprecated live flow)

CC updates replace the installation, removing patches and metadata. With the `just` flow, run it again for the new version instead.

```bash
node claude-patching.js --check     # verify patches still match
node claude-patching.js --apply     # re-apply
```

If patches no longer match (new CC version), check for an updated patch set in this repo or see [DEVELOPMENT.md](./DEVELOPMENT.md) for the porting workflow.

## Restoring (deprecated live flow)

`--apply` on a live install creates a `.bak` backup before patching. To restore:

```bash
node claude-patching.js --restore              # auto-detects install type
node claude-patching.js --native --restore     # or specify explicitly
```

## Feature Flag Inventory

`scan-feature-flags.js` extracts every GrowthBook feature flag read from the bundle. It parses each Bun chunk of the `.original` extract with acorn, resolves bindings with eslint-scope, and finds the flag accessors by what they call rather than by minified name: the main gate, its session-pinned, async and blocking variants, and any wrapper that takes the flag name in some other parameter, with a prefix, or as a property. Flag names held in constants, imported from other chunks, picked by a conditional or read out of a constant table all resolve. Line numbers point into the `.pretty` file. Run it standalone or let `--port` handle it automatically.

```bash
# Scan the current native build (.pretty or .original; the scanner parses .original)
node scan-feature-flags.js cli.js.native.pretty --save patches/<version>/flags.json

# Diff against a prior version's inventory
node scan-feature-flags.js cli.js.native.pretty --diff patches/<prev>/flags.json

# Reads the scanner could not resolve statically
node scan-feature-flags.js cli.js.native.pretty | jq -c 'select(.type=="unresolved")'
```

`--port` generates `patches/<version>/flags.json` automatically and, when a previous version's inventory exists, writes `patches/<version>/diff-<prevVersion>.json` alongside a summary in the port output. The saved inventory holds the main gate name, the full `accessors` list (name, line, what it wraps, which argument carries the flag name), per-flag defaults, line numbers and the accessors each flag is read through, a `defaultShapes` index grouping non-obvious default values by class, and an `unresolved` list: accessor calls whose flag name only exists at runtime. That list should stay short; each entry is a read the inventory cannot name.

Inventories written before 2.1.280 came from a regex scanner that only saw direct gate calls, about 70% of the flags (481 of 665 at 2.1.280). A diff against one of them lists many long-standing flags as added.

See `feature-flags-2.1.280.md` in the vault for the current override setup.

## Development

See [DEVELOPMENT.md](./DEVELOPMENT.md) for patch development, porting to new CC versions, and troubleshooting.
