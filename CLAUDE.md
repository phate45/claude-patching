# Claude Code mods

Claude Code customisations shipped as **mods**: plugins whose behaviour lives in a hooks module that hooks the engine's events. This repo holds four of them, the gate that verifies them against each CC version, and the release step the fleet installs from.

The binary-patching era (regex patches over the extracted JS, through CC 2.1.337) lives on the `archive/raw-patching-era` branch. From 2.1.339 CC ships AOT-compiled machine code with no JS source, so that approach ended there.

## Layout

| Path | What |
|------|------|
| `mods/prompt-trim/` | Rewrites what the model is sent: `hooks/rules.ts` (find/replace rules over system sections, tool descriptions, attachments) plus code paths in `register.ts` (context blocks, instruction-file dedup, hook envelope, reminders, `CLAUDE_CODE_IMMEDIATE_TOOLS`) |
| `mods/agents-skills/` | Explore defaults to sonnet; hidden agent types; project skills beat personal ones; skills disabled per session |
| `mods/input/` | Prompt abbreviations; trigger-phrase directives |
| `mods/ui/` | Random session color |
| `harness/check.ts` | The gate (see below) |
| `harness/kit.ts` | `just kit`: run a pristine binary hermetically (`--fleet`, `--capture <dir>`, `--cwd <dir>`), or summarise the mods API (`api <nouns>`) |
| `harness/lib.ts` | What the gate and the kit share: fleet launch config, hermetic HOME, launch command, capture proxy, render |
| `harness/expose/` | Harness-only mod: un-defers built-in tools so their descriptions are checkable |
| `harness/probe/` | Kit-only mod: dumps what each hook saw to `/tmp/cc-probe` |
| `versions/<v>/` | Per-version record: `baseline.md`, `modded.md`, `check.json` |
| `tests/` | `bun test` over the mods' pure helpers |
| `scripts/fleet-ready.sh` | The fleet probe behind `just fleet-ready claude` |

Recipes and their exit codes: `just --list`. A new CC version: the `porting-mods` skill.

## The gate (`just check <v>`)

Runs the pristine `upstream/<v>/claude` twice, interactive, in a tmux pane on a private socket: once with only `harness/expose`, once with every mod. An in-process proxy (`ANTHROPIC_BASE_URL`) captures the first main request of each. It passes when the mods load, the modded turn answers, and every rule's `find` occurs in the stock request and is gone from the modded one. `check.json` keeps the old `{version, success, total, passed, failed, skipped}` shape the fleet reads.

Why it is built the way it is, each learned by a wrong capture:

- **Interactive, not `-p`.** Headless sessions get a different system prompt and no AskUserQuestion, plan-mode or EndConversation tools.
- **`_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL=1`.** Without it CC treats the proxy as a gateway: fewer betas, a different prompt.
- **HOME is a fresh dir under `/tmp`.** CC reads instruction files from every ancestor of the working dir, so a scratch dir under `$HOME` pulls in `~/.claude/CLAUDE.md` as project instructions.
- **`FLEET_ENV` (in `harness/lib.ts`) mirrors wclaude** (`~/.local/bin/wclaude`, from dotfiles): the fixed env, the disallowed tools, and the env the mods read. When wclaude changes, update it here too.
- Auth is the fleet setup-token at `~/.config/fleet/secrets/claude-oauth`; checks run on Opus.

## Mods gotchas

Verify a hook's behaviour before relying on it: `just kit run <v> --fleet --capture /tmp/x -- -p '<prompt>' --plugin-dir harness/probe` shows what each hook saw (`/tmp/cc-probe`) and what went over the wire (`/tmp/x/main.md`). Interactive-only behaviour needs the same run without `-p`, inside tmux.


- **API reference:** after any `just check`, each mod holds `.claude-plugin/types/claude-code/index.d.ts`, the declarations embedded in the version that ran (gitignored, written by CC). The upstream examples are the built-in mods in `anthropics/claude-code` under `mods/`.
- **`$` may only be passed to a top-level function declaration.** The loader checks this statically and refuses the module otherwise; `const f = ($) => …` fails.
- **System prompt rewrites go through `prompt.compose`.** `prompt.section` never fires for the shared-scope body (`# Harness` and the like).
- **Tool inputs sit on `e` directly** in `tool.call` (`e.skill`, `e.file_path`).
- **`$.command.list()` reports bundled skills and built-in commands alike as `builtin`;** a name is a skill only where the skill listing or the Skill tool says so.
- **Native render trees are opaque** (`{type:"engine"}`): a `ui.render` hook can replace a row or wrap it, never edit text inside it.

## Shipping

`just release` tags the pushed commit `cc-<v>-<sha7>` (reusing the newest tag while `mods/` is unchanged since it) and stages `release/<v>/`: `claude` (the verified stock binary), `mods.tar` (`git archive <tag> mods`), `SHA256SUMS` and `tag`. The fleet's `playbooks/claude.yml` delivers both from there; `just artifact` is its read-only probe and prints the staged dir. `release/` is gitignored; re-running `just release` restores a pruned one from the same tag. On each machine the mods land in `~/.claude/mods`, where wclaude loads each folder as a `--plugin-dir`.

`just artifact-url` prints the same tag as a GitHub tarball, for installing without the fleet (chezmoi `archive` external, see README).

Solo repo: commit directly to `master`.
