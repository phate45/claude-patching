# Claude Code mods

My Claude Code adjustments, shipped as [mods](https://github.com/anthropics/claude-code/tree/main/mods): plugins that hook the engine's events, loaded with `--plugin-dir`. Each Claude Code version is checked against them before my machines roll it out.

> **Looking for the binary patcher?** Through CC 2.1.337 this repo patched the extracted JS bundle directly. From 2.1.339 Claude Code ships AOT-compiled machine code with no JS left to patch. That tooling, and every version's patch set, lives on the [`archive/raw-patching-era`](https://github.com/phate45/claude-patching/tree/archive/raw-patching-era) branch.

## The mods

| Mod | What it does | Configured by |
|-----|--------------|---------------|
| `prompt-trim` | Shortens the system prompt and tool descriptions (`hooks/rules.ts`); drops the stale date, email and noise lines from the environment block; dedups instruction files loaded twice; strips the `hook success:` envelope; keeps chosen tools out from behind ToolSearch | `CLAUDE_CODE_IMMEDIATE_TOOLS` (CSV of tool names) |
| `agents-skills` | Explore runs on sonnet unless the caller picks a model; agent types can be hidden from the model (out of the listing, dispatch refused); a project skill beats a personal one of the same name; skills can be disabled for a session (hidden from the model's listing and refused by the Skill tool; named ones also leave the `/` menu) | `CLAUDE_CODE_HIDDEN_AGENTS`, `CLAUDE_CODE_PREFER_PROJECT_SKILLS`, `CLAUDE_CODE_DISABLED_SKILLS`, `CLAUDE_CODE_DISABLED_BUNDLED_SKILLS` (CSV; `*` = all) |
| `input` | Fish-style abbreviations (`gs` → `git status`, or `/regex` keys with `$1`); "full send" appends an autonomy directive | `CLAUDE_CODE_ABBREVIATIONS` (JSON object) |
| `ui` | A random session color, so concurrent sessions are told apart | — |

Everything else I used to patch is either native now (`showThinkingSummaries`, `CLAUDE_CODE_DISABLE_CRON`, `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`) or gone.

## Using them

Point Claude Code at the folders:

```bash
claude --plugin-dir mods/prompt-trim --plugin-dir mods/agents-skills --plugin-dir mods/input --plugin-dir mods/ui
```

Or install a released set into `~/.claude/mods` with a chezmoi external, then pass each folder as a `--plugin-dir`:

```toml
[".claude/mods"]
    type = "archive"
    url = "https://github.com/phate45/claude-patching/archive/refs/tags/<tag>.tar.gz"
    include = ["*/mods/**"]
    stripComponents = 2
    exact = true
```

`just artifact-url` prints the URL of the newest release for the version that passed its check.

## Checking a new Claude Code version

Requires [just](https://just.systems), [bun](https://bun.sh), `tmux`, `jq` and `npm`.

```bash
just status       # is there a CC version newer than the last checked one?
just fetch        # pristine linux-x64 binary from npm -> upstream/<v>/claude
just check        # gate: stock vs modded turn through a capture proxy -> versions/<v>/
just test         # unit tests for the mods' helpers
git commit && git push   # `just fleet-ready claude` now answers <v>
just release      # tag the verified commit, stage release/<v>/ (stock binary + mods.tar)
```

`just check` runs one interactive turn of the untouched binary twice, without and with the mods, and captures what goes over the wire. It passes when every prompt rule matches the stock prompt and is gone from the modded one, and the mods load and answer. `versions/<v>/baseline.md` is the full stock prompt of that version, so diffing two versions shows what Anthropic changed.

Inspired by [tweakcc](https://github.com/Piebald-AI/tweakcc). Use at your own peril.
