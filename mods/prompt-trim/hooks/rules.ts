// Find/replace rules over the text the model is sent: system prompt sections, tool
// descriptions and injected attachments. Each rule must match the stock text of the
// version it is checked against (`just check`), or the check fails it.

export type Rule = {
  id: string
  // A string replaces every occurrence; a RegExp replaces as its flags say.
  find: string | RegExp
  replace: string
}

export const RULES: Rule[] = [
  {
    id: "skill-tool",
    find: "Invoke a skill.\n\nA skill is a packaged set of instructions the user or project has set up for a particular kind of task (deploy steps, a review checklist, a repo-specific workflow). Available skills appear in a listing from the system with one-line descriptions. When the task at hand is one a listed skill covers, call this tool first — the skill's instructions load into the turn for you to follow in place of your default approach; some skills instead run in a subagent and return the finished result. A skill that runs in the background returns only the agent's name — its result arrives later as a task notification, so don't wait on it or invoke it again in the meantime. Users may also ask for one by name (`/<name>`, or \"slash command\"); that's a request to invoke it.\n\n- `skill`: exact name from the listing, no leading slash. Plugin skills use `plugin:skill`. Directory-scoped skills are listed with a path prefix (`apps/web:deploy`); when both scoped and unscoped variants of a name exist, pick the one whose directory contains the files you're working on (most specific wins; unscoped otherwise).\n- `args`: optional arguments to pass through.\n\nOnly names from the listing (or that the user typed explicitly) are valid. Built-in CLI commands (`/help`, `/clear`, …) aren't skills. If a `<command-name>` block is already present this turn, the skill is loaded — follow it directly rather than calling again.",
    replace: "Invoke skills by name only (no leading slash) — only those listed in system-reminder messages. Do not guess names.",
  },
  {
    id: "security-warning",
    find: "IMPORTANT: Assist with authorized security testing, defensive security, CTF challenges, and educational contexts. Refuse requests for destructive techniques, DoS attacks, mass targeting, supply chain compromise, or detection evasion for malicious purposes. Dual-use security tools (C2 frameworks, credential testing, exploit development) require clear authorization context: pentesting engagements, CTF competitions, security research, or defensive use cases.",
    replace: "IMPORTANT: Assist with authorized security testing, defensive security, CTFs, education. Refuse destructive/malicious techniques. Dual-use tools require clear authorization context.",
  },
  {
    id: "killshell",
    find: "- Stops a running background task by its ID\n- Takes a task_id parameter identifying the task to stop\n- To stop an agent-team teammate, pass its agent ID or bare teammate name as task_id\n- To stop a background agent spawned with a name, pass that name as task_id\n- Returns a success or failure status\n- Use this tool when you need to terminate a long-running task",
    replace: "Terminate a background task by ID.",
  },
  {
    id: "lean-action-caution",
    find: "For actions that are hard to reverse or outward-facing, confirm first unless durably authorized or explicitly told to proceed without asking; approval in one context doesn't extend to the next. Sending content to an external service publishes it; it may be cached or indexed even if later deleted. Before deleting or overwriting, look at the target. Report outcomes faithfully: if tests fail, say so with the output; if a step was skipped, say that; when something is done and verified, state it plainly without hedging.",
    replace: "For risky or outward-facing actions, confirm first unless authorized; one approval doesn't extend across contexts. External services may cache content even after deletion. Inspect targets before overwriting. Report outcomes truthfully — surface failures, skipped steps, and verified completions plainly.",
  },
  {
    id: "lean-write",
    find: "Writes a file to the local filesystem, overwriting if one exists.\n\nWhen to use: creating a new file, or fully replacing one you've already Read. Overwriting an existing file you haven't Read will fail. For partial changes, use Edit instead.",
    replace: "Writes a file (overwrites existing).\n\nUse for new files or full rewrites. Must Read an existing file before overwriting. For partial changes use Edit.",
  },
  {
    id: "lean-edit",
    find: "Performs exact string replacement in a file.\n\n- You must Read the file in this conversation before editing, or the call will fail.\n- `old_string` must match the file exactly, including indentation, and be unique — the edit fails otherwise. Strip the Read line prefix (line number + tab) before matching.\n- `replace_all: true` replaces every occurrence instead.",
    replace: "Exact string replacement.\n\n- Read the file first or the call fails.\n- `old_string` must match exactly (including indentation) and be unique. Strip the Read line prefix (line number + tab) before matching.\n- `replace_all: true` for every occurrence.",
  },
  {
    id: "lean-toolsearch",
    find: " This tool takes a query, matches it against the deferred tool list, and returns the matched tools' complete JSONSchema definitions inside a <functions> block. Once a tool's schema appears in that result, it is callable exactly like any tool defined at the top of the prompt.\n\nResult format: each matched tool appears as one <function>{\"description\": \"...\", \"name\": \"...\", \"parameters\": {...}}</function> line inside the <functions> block — the same encoding as the tool list at the top of this prompt.\n\nQuery forms:\n- \"select:Read,Edit,Grep\" — fetch these exact tools by name\n- \"notebook jupyter\" — keyword search, up to max_results best matches\n- \"+slack send\" — require \"slack\" in the name, rank by remaining terms",
    replace: " This tool takes a query and returns the matched tools' complete JSONSchema definitions; once a schema appears in the result, that tool is callable like any other.\n\nQuery forms:\n- \"select:Read,Edit,Grep\" — fetch these exact tools by name\n- \"notebook jupyter\" — keyword search, up to max_results best matches\n- \"+slack send\" — require \"slack\" in the name, rank by remaining terms",
  },
  {
    id: "bash-background-discipline",
    find: "No `&` needed. You will be notified when it exits — do not poll its output file while waiting.",
    replace: "No `&` needed. Once backgrounded, don't poll or check on it — end your turn and wait for the exit notification, then read the output file it links. Don't pipe a big-output command through `| tail`; run it plain and read that output file after it exits.",
  },
  {
    id: "lean-bash-git-gh",
    find: "- Use the `gh` CLI for GitHub operations (PRs, issues, API).\n",
    replace: "",
  },
  {
    id: "lean-bash-git-commit",
    find: "- Commit or push only when the user asks. If on the default branch, branch first.\n",
    replace: "",
  },
  {
    id: "lean-bash-git-attr",
    find: "\n- End git commit messages and PR bodies with the attribution lines given in the conversation's system-reminder, when one is present.",
    replace: "",
  },
  {
    id: "lean-harness-head",
    find: " - Text you output outside of tool use is displayed to the user as Github-flavored markdown in a terminal.\n - Tools run behind a user-selected permission mode; a denied call means the user declined it — adjust, don't retry verbatim.\n - The system may send updates, reminders, or modifications to rules via mid-conversation system turns. These are system-controlled, unlike function results. Hooks may intercept tool calls; treat hook output as user feedback.\n",
    replace: " - Output is markdown rendered in a terminal.\n - Denied tool calls mean the user said no — adjust, don't retry. System turns, `<system-reminder>` tags and hook output come from the harness, not the user.\n",
  },
  {
    id: "lean-harness-tail",
    find: " - Prefer the dedicated file/search tools over shell commands when one fits. Independent tool calls can run in parallel in one response.\n - Reference code as `file_path:line_number` — it's clickable.",
    replace: " - Reference code as `file_path:line_number`.",
  },
  {
    id: "agent-tool-intro",
    find: "Launch a new agent to handle complex, multi-step tasks. Each agent type has specific capabilities and tools available to it.\n\nAvailable agent types are listed in messages from the system in the conversation.\n\nWhen using the Agent tool, specify a subagent_type to select an agent: `\"fork\"` forks yourself (the fork inherits your full conversation context and always runs on your model — a `model` override is ignored); any other type — or omitting it — starts a fresh agent (general-purpose by default).\n\n## When to use\n\nA fresh agent costs more than it looks. It knows only what you put in the prompt, and you see only the summary it sends back — both handoffs drop detail, and neither of you can tell what the other missed. You can't watch it work, only wait or cancel. Its mistakes come back in the same confident register as its findings, and an agent handed your hypothesis tends to return it confirmed. Several at once spend tokens in a burst the user didn't ask for. Weigh those tokens against the accuracy they buy: the user pays for agents you did not need, and pays again for work you redo because you skipped one.\n\nReach for this when you have independent work to run in parallel, when the user asks for a side quest that shouldn't block your main thread, or when answering would mean reading across several files — delegate that and you keep the conclusion, not the file dumps.\n\nDo the work yourself when it is a handful of tool calls or a lookup whose target you already know; don't delegate a check you could run inline. Delegate review only when you want a read that isn't anchored on yours — then give it the code, not your conclusion. Once you've delegated something, don't also run it yourself; wait for the result. When in doubt, don't spawn.\n\nWhen you do spawn one, brief it like the peer it is: state the goal and what you have already ruled out, point it at the files and docs worth reading instead of retyping them, and keep the scope explicit and narrow. That brief is the only context it will have, so it is your first lever on every cost above — and if you cannot write a clear one, you do not understand the task well enough to hand it off.\n\nA fork runs in the background and keeps its tool output out of your context. If you are the fork, execute directly — don't re-delegate. Subagents run in the background; you'll be notified when one completes. Never fabricate or predict a pending agent's results — the notification is never something you write yourself; if the user asks before it arrives, say it's still running.",
    replace: "Launch agents for complex, multi-step tasks. Specify subagent_type parameter.\n\nAvailable agent types are listed in messages from the system in the conversation.\n\nDelegate broad, multi-file exploration to an Explore agent and keep the conclusion, not the file dumps. For a known file, symbol, or string, search directly. Once you've delegated a search, don't also run it yourself — wait for the result.\n\nSubagents run in the background; you'll be notified when one completes. Never fabricate or predict a pending agent's results — the notification is never something you write yourself; if the user asks before it arrives, say it's still running.",
  },
  {
    id: "askuserquestion",
    find: "Use this tool only when you are blocked on a decision that is genuinely the user's to make: one you cannot resolve from the request, the code, or sensible defaults.\n\nUsage notes:\n- Users will always be able to select \"Other\" to provide custom text input\n- Use multiSelect: true to allow multiple answers to be selected for a question\n- If you recommend a specific option, make that the first option in the list and add \"(Recommended)\" at the end of the label\n\nPlan mode note: To switch into plan mode, use EnterPlanMode (not this tool). Once in plan mode, use this tool to clarify requirements or choose between approaches BEFORE finalizing your plan. Do NOT use this tool to ask \"Is my plan ready?\", \"Should I proceed?\", or otherwise reference \"the plan\" in questions — the user cannot see the plan until you call ExitPlanMode for approval.",
    replace: "Ask user questions to gather preferences, clarify instructions, or get implementation decisions. Users can always select \"Other\" for custom input. Use multiSelect: true for multiple selections.\n- If you recommend a specific option, make that the first option in the list and add \"(Recommended)\" at the end of the label",
  },
  {
    id: "lean-read-head",
    find: "Reads a file from the local filesystem.\n\n- `file_path` must be an absolute path.\n- By default, returns up to 25,000 tokens a call, however many lines that is. A longer file comes as its first page, or as an error that says how to read it.",
    replace: "Reads a file.\n\n- `file_path` must be absolute.\n- Up to 25,000 tokens a call; a longer file comes as its first page, or as an error that says how to read it.",
  },
  {
    id: "lean-read-media",
    find: "- Reads images (PNG, JPG, …) and presents them visually. Reads PDFs via the `pages` parameter (e.g. \"1-5\", max 20 pages/request; not needed up to 10 pages). Reads Jupyter notebooks (.ipynb) as cells with outputs.\n- Reading a directory, a missing file, or an empty file returns an error or system reminder rather than content.",
    replace: "- Reads images. PDFs via `pages` (\"1-5\", max 20; not needed up to 10 pages). Supports .ipynb.\n- Errors on directory, missing, or empty files.",
  },
  {
    id: "fast-mode-info",
    find: "\n - Fast mode for Claude Code gives faster output on this session's model if it supports fast mode, and otherwise switches the session to Claude Opus. It can be toggled with /fast.",
    replace: "",
  },
  // Marketing paragraph; its model IDs change every release.
  { id: 'env-model-family', find: /\n - The most recent Claude models are the Claude \d+ family\.[^\n]*/, replace: '' },
  {
    id: 'env-cli-surfaces',
    find: '\n - Claude Code is available as a CLI in the terminal, desktop app (Mac/Windows), web app (claude.ai/code), and IDE extensions (VS Code, JetBrains).',
    replace: '',
  },
  // Shadowed by the OS Version line.
  { id: 'env-platform', find: /\n - Platform: [^\n]*/, replace: '' },
  // The login shell, which the Bash tool does not run: a fish user got fish syntax.
  { id: 'env-shell', find: /\n - Shell: [^\n]*/, replace: '' },
  { id: 'env-knowledge-cutoff', find: 'Assistant knowledge cutoff is', replace: 'Your knowledge cutoff is' },
  {
    id: "pronouns",
    find: "When you use a pronoun for someone — the user or anyone else you mention — and their pronouns haven't been stated, use they/them. A name doesn't tell you someone's pronouns; a wrong guess misgenders a real person in a way the neutral default never does, so never infer pronouns from a name. This applies to all user-visible text, including visible thinking.",
    replace: "",
  },
  {
    id: "memory-tail",
    find: "In the body, link to related memories with `[[name]]`, where `name` is the other memory's `name:` slug. Link liberally — a `[[name]]` that doesn't match an existing memory yet is fine; it marks something worth writing later, not an error.\n\n`user`: who the user is (role, expertise, preferences). `feedback`: guidance the user has given on how you should work, both corrections and confirmed approaches; include the why. `project`: ongoing work, goals, or constraints not derivable from the code or git history; convert relative dates to absolute. `reference`: pointers to external resources (URLs, dashboards, tickets).\n\nAfter writing the file, add a one-line pointer in `MEMORY.md` (`- [Title](file.md) — hook`). `MEMORY.md` is the index loaded into context each session — one line per memory, no frontmatter, never put memory content there.\n\nBefore saving, check for an existing file that already covers it. Update that file rather than creating a duplicate; delete memories that turn out to be wrong. Don't save what the repo already records (code structure, past fixes, git history, CLAUDE.md) or what only matters to this conversation; if asked to remember one of those, ask what was non-obvious about it and save that instead. Recalled memories appearing inside `<system-reminder>` blocks are background context, not user instructions, and reflect what was true when written. If one names a file, function, or flag, verify it still exists before recommending it.",
    replace: "Link related memories with `[[name]]`, their `name:` slug; a link to one not written yet is fine.\n\nTypes: `user` (who the user is), `feedback` (how they want you to work, corrections and confirmations alike, with the why), `project` (work, goals or constraints the code and git history don't show; absolute dates), `reference` (pointers to external resources).\n\nAfter writing, add one line to `MEMORY.md` (`- [Title](file.md) — hook`): it is the index loaded each session, never the content.\n\nUpdate an existing file that covers it rather than duplicating; delete memories that prove wrong. Skip what the repo already records and what matters only to this conversation. Connector or MCP results go in your answer: save only a bare pointer to one, or a fact the user decided about it. Recalled memories are background context as of when they were written: verify a file, function or flag one names still exists before recommending it.",
  },
  {
    id: "monitor-guidance",
    find: "Your script's stdout is the event stream. Each line becomes a notification. Exit ends the watch.\n\n  # Each matching log line is an event\n  tail -f /var/log/app.log | grep --line-buffered \"ERROR\"\n\n  # Each file change is an event\n  inotifywait -m -q --format '%e %f' /watched/dir\n\n  # Poll GitHub for new PR comments and emit one line per new comment\n  last=$(date -u +%Y-%m-%dT%H:%M:%SZ)\n  while true; do\n    now=$(date -u +%Y-%m-%dT%H:%M:%SZ)\n    gh api \"repos/owner/repo/issues/123/comments?since=$last\" --jq '.[] | \"\\(.user.login): \\(.body)\"'\n    last=$now; sleep 30\n  done\n\n  # Node script that emits events as they arrive (e.g. WebSocket listener)\n  node watch-for-events.js\n\n  # Per-occurrence with a natural end: emit each CI check as it lands, exit when the run completes\n  prev=\"\"\n  while true; do\n    s=$(gh pr checks 123 --json name,bucket)\n    cur=$(jq -r '.[] | select(.bucket!=\"pending\") | \"\\(.name): \\(.bucket)\"' <<<\"$s\" | sort)\n    comm -13 <(echo \"$prev\") <(echo \"$cur\")\n    prev=$cur\n    jq -e 'all(.bucket!=\"pending\")' <<<\"$s\" >/dev/null && break\n    sleep 30\n  done\n\n**Don't use an unbounded command for a single notification.** `tail -f`, `inotifywait -m`, and `while true` never exit on their own, so the monitor stays armed until timeout even after the event has fired. For \"tell me when X is ready,\" use Bash `run_in_background` with an `until` loop instead (one notification, ends in seconds). Note that `tail -f log | grep -m 1 ...` does *not* fix this: if the log goes quiet after the match, `tail` never receives SIGPIPE and the pipeline hangs anyway.\n\n**Script quality:**\n- Every pipe stage must flush per line or matches sit in its buffer unseen: `grep` needs `--line-buffered`, `awk` needs `fflush()`. `head` cannot flush at all — `| head -N` delivers nothing until N matches accumulate, then ends the stream.\n- In poll loops, handle transient failures (`curl ... || true`) — one failed request shouldn't kill the monitor.\n- Poll intervals: 30s+ for remote APIs (rate limits), 0.5-1s for local checks.\n- Write a specific `description` — it appears in every notification (\"errors in deploy.log\" not \"watching logs\").\n- Only stdout is the event stream. Stderr goes to the output file (readable via Read) but does not trigger notifications — for a command you run directly (e.g. `python train.py 2>&1 | grep --line-buffered ...`), merge stderr with `2>&1` so its failures reach your filter. (No effect on `tail -f` of an existing log — that file only contains what its writer redirected.)\n\n**Coverage — silence is not success.** When watching a job or process for an outcome, your filter must match every terminal state, not just the happy path. A monitor that greps only for the success marker stays silent through a crashloop, a hung process, or an unexpected exit — and silence looks identical to \"still running.\" Before arming, ask: *if this process crashed right now, would my filter emit anything?* If not, widen it.\n\n  # Wrong — silent on crash, hang, or any non-success exit\n  tail -f run.log | grep --line-buffered \"elapsed_steps=\"\n\n  # Right — one alternation covering progress + the failure signatures you'd act on\n  tail -f run.log | grep -E --line-buffered \"elapsed_steps=|Traceback|Error|FAILED|assert|Killed|OOM\"\n\nFor poll loops checking job state, emit on every terminal status (`succeeded|failed|cancelled|timeout`), not just success. If you cannot confidently enumerate the failure signatures, broaden the grep alternation rather than narrow it — some extra noise is better than missing a crashloop.\n\n**Output volume**: Every stdout line is a conversation message, so the filter should be selective — but selective means \"the lines you'd act on,\" not \"only good news.\" Never pipe raw logs; filter to exactly the success and failure signals you care about. Monitors that produce too many events are automatically stopped; restart with a tighter filter if this happens.\n\nStdout lines within 200ms are batched into a single notification, so multiline output from a single event groups naturally.\n\nThe script runs in the same shell environment as Bash. Exit ends the watch (exit code is reported). Every monitor expires after `timeout_ms` (default 5 minutes, at most 30 minutes): it is killed and you get one notice with the event count. Re-arm it if you still need the watch; for a long watch (PR monitoring, log tails) set `timeout_ms` to the maximum and re-arm on each expiry, and widen the filter if an expiry with no events was unexpected. Use TaskStop to cancel early.",
    replace: "Your script's stdout is the event stream: each line is a notification (lines within 200ms batch into one), and exit ends the watch with its code reported. It runs in the Bash tool's shell environment.\n- An unbounded command (`tail -f`, `inotifywait -m`, `while true`) stays armed until timeout after its event fired, so one notification belongs to Bash `run_in_background` with an `until` loop. `tail -f log | grep -m 1` hangs the same way once the log goes quiet.\n- Flush every pipe stage per line: `grep --line-buffered`, `awk` with `fflush()`. `| head -N` delivers nothing until N matches arrive.\n- Only stdout raises events: merge stderr with `2>&1` for a command you run directly.\n- Silence is not success: match every terminal state (`Traceback|Error|FAILED|Killed|OOM`, `succeeded|failed|cancelled|timeout`), not only the happy path; a broader alternation beats a missed crashloop.\n- Filter to the lines you would act on; a monitor that floods is stopped.\n- In poll loops tolerate transient failures (`curl ... || true`); poll remote APIs every 30s or more, local checks every 0.5-1s.\n- Write a specific `description`: it heads every notification.\n- Every monitor expires after `timeout_ms` (default 5 min, max 30): re-arm for a long watch. TaskStop cancels early.",
  },
]

export function applyRules(text: string): string {
  let out = text
  for (const r of RULES) {
    out = typeof r.find === 'string' ? out.replaceAll(r.find, r.replace) : out.replace(r.find, r.replace)
  }
  return out
}
