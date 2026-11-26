#!/usr/bin/env node
/**
 * patch-disable-skills.js (2.1.332)
 *
 * Session-scoped, source-agnostic skill filtering — the "Claude Code Profiles"
 * lever. Disable ANY skill by name (bundled, project, user, or plugin) for the
 * current session via an env var, so it drops out of the model's skill_listing
 * context AND the /slash surface, and the Skill tool refuses it, WITHOUT
 * unregistering it.
 *
 * ── Skill tool site ──────────────────────────────────────────────────────
 * Hiding alone never blocks invocation: the Skill tool resolves names through
 * its own loader, `async function fe(e){let o=…(e.storageV5)),s=e.mcpCommands(),
 * …}`, called from its validateInput, checkPermissions and call. Its body has
 * several returns (an adopted-MCP-skill branch plus the default), so site 3
 * renames the loader to `<name>_dsk` and puts a filtering wrapper under the
 * original name; the lookup misses and the tool answers "Unknown skill".
 *
 *   CLAUDE_CODE_DISABLED_SKILLS='code-review,security-review,deep-research' claude
 *
 * ── 2.1.246 restructure ──────────────────────────────────────────────────
 * The old single RC8 merge chokepoint `l=NM_(M7([...spread]));return` is gone.
 * The merge is a dedupe-by-name ternary `g.length>0?nCe(Ds([...],"name")):
 * Ds([...],"name")` that appears at TWO sites — no longer one shared list:
 *   1. skill_listing attachment builder: `R=…,{agentContext:H}=e;if(…)
 *      R=sCe(R,G8());` — feeds the model's context.
 *   2. command/slash builder: `R=…,H=o===void 0?sCe(R,G8()):R;
 *      return{merged:R,included:H}` — feeds the /slash surface.
 * To keep the documented dual-surface behavior we filter BOTH, keyed off one
 * shared `globalThis.__disabledSkills` Set (global → cross-chunk-safe). Merged-
 * list var names are captured, never hardcoded. Filters splice AFTER each
 * comma-let statement, never inside it.
 *
 * Difference from patch-disable-bundled-skills.js: that blocks at REGISTRATION
 * (bundled-only, permanent); THIS filters the assembled list (any source,
 * session-scoped, keeps registration).
 *
 *   node patch-disable-skills.js <cli.js path>
 *   node patch-disable-skills.js --check <cli.js path>
 */

const fs = require('fs');
const output = require('../../../lib/output');

const args = process.argv.slice(2);
const dryRun = args[0] === '--check';
const targetPath = dryRun ? args[1] : args[0];

if (!targetPath) {
  output.error('Usage: node patch-disable-skills.js [--check] <cli.js path>');
  process.exit(1);
}

let content;
try {
  content = fs.readFileSync(targetPath, 'utf8');
} catch (err) {
  output.error(`Failed to read ${targetPath}`, [err.message]);
  process.exit(1);
}

if (content.includes('globalThis.__disabledSkills')) {
  output.result('dry_run', 'command list already patched with session skill filter');
  process.exit(0);
}

// Lazy-init the disable Set once (trimmed, empties dropped). Idempotent via the
// void-0 guard, so it is safe to emit at both sites.
const initSet =
  `if(globalThis.__disabledSkills===void 0){` +
    `let _e=process.env.CLAUDE_CODE_DISABLED_SKILLS;` +
    `globalThis.__disabledSkills=_e?new Set(_e.split(",").map((s)=>s.trim()).filter(Boolean)):new Set` +
  `}`;
const filterExpr = (v) => `${v}=${v}.filter((c)=>!globalThis.__disabledSkills.has(c.name))`;

// ── Site 1: skill_listing builder ─────────────────────────────────────────
//   R=g.length>0?nCe(Ds([...],"name")):Ds([...],"name"),{agentContext:H}=e;if(az(H)||…)R=sCe(R,G8());
// Since 2.1.332 the dedupe key is an accessor: Ds([...],(Ze)=>Ze.name).
const site1 = /([\w$]+)=[\w$]+\.length>0\?[\w$]+\(([\w$]+)\(\[[^\]]+\],(?:"name"|\(([\w$]+)\)=>\3\.name)\)\):\2\(\[[^\]]+\],(?:"name"|\(([\w$]+)\)=>\4\.name)\),\{agentContext:[\w$]+\}=[\w$]+;if\([^;]*?\)\1=[\w$]+\(\1,[\w$]+\(\)\);/;
const m1 = content.match(site1);

if (!m1) {
  output.error('Could not find skill_listing merged list (site 1)', [
    'Expected: R=g.length>0?nCe(Ds([...],"name")):Ds([...],"name"),{agentContext:H}=e;if(az(H)||…)R=sCe(R,G8());',
    'The skill_listing merge structure may have changed',
  ]);
  process.exit(1);
}

const listVar1 = m1[1];
output.discovery('skill_listing merged list (site 1)', listVar1, {
  helper: `${m1[2]}(...)`,
  'env var': 'CLAUDE_CODE_DISABLED_SKILLS',
});

const repl1 = `${m1[0]}${initSet}if(globalThis.__disabledSkills.size)${filterExpr(listVar1)};`;

// ── Site 2: /slash command builder ────────────────────────────────────────
//   R=h.length>0?nCe(Ds([...],"name")):Ds([...],"name"),H=o===void 0?sCe(R,G8()):R;return{merged:R,included:H}
const site2 = /(([\w$]+)=[\w$]+\.length>0\?[\w$]+\(([\w$]+)\(\[[^\]]+\],"name"\)\):\3\(\[[^\]]+\],"name"\),([\w$]+)=[\w$]+===void 0\?[\w$]+\(\2,[\w$]+\(\)\):\2;)(return\{merged:\2,included:\4\})/;
const m2 = content.match(site2);

if (!m2) {
  output.error('Could not find /slash merged list (site 2)', [
    'Expected: R=h.length>0?nCe(Ds(...)):Ds(...),H=o===void 0?sCe(R,G8()):R;return{merged:R,included:H}',
    'The command-list merge structure may have changed',
  ]);
  process.exit(1);
}

const letTail2 = m2[1];   // ...R=…,H=…;
const mergedVar = m2[2];  // R
const includedVar = m2[4]; // H
const returnStmt = m2[5]; // return{merged:R,included:H}

output.discovery('/slash merged list (site 2)', mergedVar, {
  'included var': includedVar,
  helper: `${m2[3]}(...)`,
});

const repl2 =
  `${letTail2}${initSet}` +
  `if(globalThis.__disabledSkills.size){${filterExpr(mergedVar)};${filterExpr(includedVar)}}` +
  `${returnStmt}`;

// ── Site 3: Skill tool lookup list ────────────────────────────────────────
//   async function fe(e){let o=Lye(await Fm(vd(),e.storageV5)),s=e.mcpCommands(),…}
// Since 2.1.332 the first list spreads an extra source: let n=[...Yke(await Ih(…)),...hae()],o=… (hae: hidden stub commands)
const site3 = /async function ([\w$]+)\(e\)\{(let [\w$]+=(?:\[\.\.\.)?[\w$]+\(await [\w$]+\([\w$]+\(\),e\.storageV5\)\)(?:,\.\.\.[\w$]+\(\)\])?,[\w$]+=e\.mcpCommands\(\),)/;
const m3 = content.match(site3);

if (!m3) {
  output.error('Could not find Skill tool lookup list (site 3)', [
    'Expected: async function fe(e){let o=Lye(await Fm(vd(),e.storageV5)),s=e.mcpCommands(),…}',
    'The Skill tool command loader may have changed',
  ]);
  process.exit(1);
}

const loaderName = m3[1];
const innerName = `${loaderName}_dsk`;
if (new RegExp(`\\b${innerName.replace(/\$/g, '\\$')}\\b`).test(content)) {
  output.error(`Skill tool loader rename target ${innerName} already exists`, ['Pick another suffix']);
  process.exit(1);
}

output.discovery('Skill tool lookup list (site 3)', loaderName, { 'renamed to': innerName });

// Wrapping the whole loader covers every return path in its body.
const repl3 =
  `async function ${loaderName}(e){let _r=await ${innerName}(e);${initSet}` +
  `return globalThis.__disabledSkills.size?_r.filter((c)=>!globalThis.__disabledSkills.has(c.name)):_r}` +
  `async function ${innerName}(e){${m3[2]}`;

output.modification('skill filter (site 1)', m1[0].slice(0, 60) + '…', repl1.slice(0, 60) + '…');
output.modification('skill filter (site 2)', m2[0].slice(0, 60) + '…', repl2.slice(0, 60) + '…');
output.modification('skill filter (site 3)', m3[0].slice(0, 60) + '…', repl3.slice(0, 60) + '…');

if (dryRun) {
  output.result('dry_run', `All three skill-list sites found (${listVar1}, ${mergedVar}, Skill tool) — ready to patch`);
  process.exit(0);
}

content = content.replace(m1[0], () => repl1);
content = content.replace(m2[0], () => repl2);
content = content.replace(m3[0], () => repl3);

try {
  fs.writeFileSync(targetPath, content);
  output.result('success', `Patched the three skill-list sites in ${targetPath}`);
  output.info('Set CLAUDE_CODE_DISABLED_SKILLS to a comma-separated list of skill names to hide this session');
} catch (err) {
  output.error('Failed to write patched file', [err.message]);
  process.exit(1);
}
