// isolation.mjs — persona tool isolation (panelist#72).
//
// A panelist persona reacts to an artifact as a cold reader — that signal is
// only meaningful if the persona knows nothing beyond the artifact and its own
// identity. Before this module, isolation was PROMPT-ENFORCED ONLY: if the host
// running spawn()/runPersona() (e.g. a general-purpose subagent with an MCP
// memory server attached) granted the persona ambient tools, nothing in
// panelist's code or output revealed it, and a contaminated verdict was
// indistinguishable from a clean one.
//
// This module is the deny/allow decision as an independent, testable unit —
// NOT inline in spawn.mjs's happy path. spawn.mjs (and, via it, runner.mjs)
// build a gate from this module and thread it through, as do score.mjs and
// junction.mjs. The per-run bookkeeping every plane repeats around a model call
// (merging adapter-reported denials, tracking tools used, building the envelope)
// lives in one place: createIsolationTracker below.

//
// Design:
//   - Deny by default. spawn()/runPersona() grant NO tools unless opts.tools
//     names them explicitly.
//   - The allowlist is exact-match only. There is no wildcard, no category,
//     no "grant everything" shorthand — resolveEffectiveTools THROWS on one,
//     because a wildcard is exactly the shape that would silently re-open
//     discovery. Fail closed and loud, same posture as spawn's throwingClient.
//   - Closed under discovery. A tool-discovery/tool-search capability is
//     itself a tool (DISCOVERY_TOOLS lists common identifiers for it) — it is
//     never implicitly granted by granting some other tool, and must be named
//     explicitly like any other tool id to be permitted.
//   - Attempted-but-denied calls are reported, not swallowed: createToolGate's
//     check() records a denial (tool/reviewer/at) on refusal so a persona
//     reaching for a lookup is visible signal, not silently dropped.
//
// Pure, zero-dep ESM. Nothing here talks to a model or a real tool — an actual
// agentic adapter (deps.client) is responsible for calling gate.check() before
// dispatching a tool call, or for reporting its own denials via
// res.deniedToolCalls, which createIsolationTracker merges in. An adapter MAY also report
// the tools it actually invoked via res.toolsUsed (panelist#278); panelist
// records that as `isolation.used` and flags out-of-allowlist entries in
// `isolation.unexpected`. Reporting honestly remains the adapter's job.

/**
 * Known identifiers for a tool-discovery/tool-search capability — the thing
 * that, if granted, would silently re-open the full tool set no matter what
 * else was denied. Not exhaustive (host tool-naming is not standardized);
 * used by tests to assert the invariant holds for the common shapes, and
 * available to callers who want to pre-screen a requested allowlist.
 */
export const DISCOVERY_TOOLS = Object.freeze([
  "tool-search",
  "tool_search",
  "toolsearch",
  "list-tools",
  "list_tools",
  "listtools",
  "discover-tools",
  "discover_tools",
  "discovertools",
  "search-tools",
  "search_tools",
]);

const WILDCARD_VALUES = new Set(["*", "all", "any"]);

const WILDCARD_ERROR =
  "panelist isolation: wildcard tool grants are not supported — list tools explicitly by id. " +
  "A tool-discovery/tool-search capability is itself a tool and must be named explicitly like " +
  "any other; it is never bundled by a wildcard (this is what keeps isolation closed under discovery).";

/**
 * Resolve a caller's requested tool list into the effective, deduped allowlist.
 * `undefined`/`null` (opts.tools omitted) resolves to `[]` — deny by default.
 * Throws on a wildcard/boolean grant or a malformed tool id; never silently
 * widens or narrows a mis-shaped request.
 * @param {undefined|null|string[]} requested
 * @returns {string[]}
 */
export function resolveEffectiveTools(requested) {
  if (requested === undefined || requested === null) return [];
  if (requested === true || (typeof requested === "string" && WILDCARD_VALUES.has(requested.toLowerCase()))) {
    throw new Error(WILDCARD_ERROR);
  }
  if (!Array.isArray(requested)) {
    throw new Error("panelist isolation: opts.tools must be an array of tool identifiers, or omitted for none.");
  }
  const tools = [];
  for (const t of requested) {
    if (typeof t !== "string" || !t.trim()) {
      throw new Error(`panelist isolation: invalid tool identifier ${JSON.stringify(t)} — tool ids must be non-empty strings.`);
    }
    if (WILDCARD_VALUES.has(t.trim().toLowerCase())) {
      throw new Error(WILDCARD_ERROR);
    }
    const id = t.trim();
    if (!tools.includes(id)) tools.push(id);
  }
  return tools;
}

/** Is `toolId` in the effective allowlist? Exact match only. */
export function isToolGranted(toolId, effectiveTools) {
  return typeof toolId === "string" && Array.isArray(effectiveTools) && effectiveTools.includes(toolId);
}

/** Build one denial record for the locked `isolation.denied[]` shape. */
export function recordDenial(toolId, reviewer, at) {
  return {
    tool: toolId,
    reviewer: reviewer == null ? null : String(reviewer),
    at: typeof at === "string" && at ? at : new Date().toISOString(),
  };
}

/**
 * Build a tool gate: the independently testable deny/allow unit spawn.mjs
 * (and any other caller) uses instead of inlining the decision. `check(toolId)`
 * both decides AND appends a denial record on refusal, so a caller can hand
 * the gate to an adapter and read `gate.denied` back afterward. `deps.toolGate`
 * lets multiple spawn() calls in one panel share a gate (and its denied log).
 * @param {object} [opts]
 *   @param {undefined|null|string[]} [opts.tools]  requested allowlist (see resolveEffectiveTools).
 *   @param {string} [opts.reviewer]  attributed on every denial this gate records.
 * @returns {{ tools: string[], check: (toolId: string) => boolean, denied: object[] }}
 */
export function createToolGate({ tools, reviewer } = {}) {
  const effectiveTools = resolveEffectiveTools(tools);
  const denied = [];
  return {
    tools: effectiveTools,
    check(toolId) {
      const allowed = isToolGranted(toolId, effectiveTools);
      if (!allowed) denied.push(recordDenial(toolId, reviewer));
      return allowed;
    },
    denied,
  };
}

/**
 * Normalize a client-reported denial entry — a bare tool-id string, or a
 * `{ tool, at }` object — into the locked `isolation.denied[]` shape via
 * recordDenial. Used by createIsolationTracker, the single merge point shared
 * by score.mjs, spawn.mjs, and junction.mjs (they differ only in the reviewer
 * string their call sites pass).
 * @param {string|{tool: string, at?: string}} entry
 * @param {string} reviewer
 * @returns {object|null}
 */
export function normalizeReportedDenial(entry, reviewer) {
  if (typeof entry === "string") return recordDenial(entry, reviewer);
  if (entry && typeof entry === "object" && typeof entry.tool === "string") {
    return recordDenial(entry.tool, reviewer, entry.at);
  }
  return null;
}

/**
 * Normalize an adapter's self-reported `res.toolsUsed` (panelist#278) — the
 * tool ids the adapter says it actually invoked during one complete() call.
 * Returns a string array (non-string entries dropped), or `null` when the
 * adapter did not report: `toolsUsed` absent or not an array. `[]` is a real
 * report ("invoked nothing") and is never used to mean "not reported".
 * @param {object} res  one complete() response.
 * @returns {string[]|null}
 */
export function normalizeReportedToolsUsed(res) {
  if (!res || typeof res !== "object" || !Array.isArray(res.toolsUsed)) return null;
  return res.toolsUsed.filter((t) => typeof t === "string");
}

/**
 * Accumulate per-call `toolsUsed` reports across a run (panelist#278), so the
 * "every call reported" rule lives in one place. `add(res)` takes one ok
 * complete() response; `used()` returns the sorted, de-duplicated union, or
 * `null` if ANY call added did not report. A run with no call returns `[]`:
 * nothing was invoked, so nothing went unreported.
 * @returns {{ add: (res: object) => void, used: () => string[]|null }}
 */
export function createToolsUsedAccumulator() {
  const set = new Set();
  let unreported = false;
  return {
    add(res) {
      const reported = normalizeReportedToolsUsed(res);
      if (reported === null) unreported = true;
      else for (const t of reported) set.add(t);
    },
    used() {
      return unreported ? null : [...set].sort();
    },
  };
}

/**
 * Build the locked `isolation` envelope shape: `{ tools, denied, used, unexpected }`.
 *   - `used` (panelist#278): the sorted, de-duplicated tool ids the adapter
 *     reported invoking, or `null` when tool use was not reported. Non-string
 *     entries are dropped; a non-array (including omitted) is `null`.
 *   - `unexpected`: entries of `used` not granted by `tools` (same exact-match
 *     rule as isToolGranted). Always an array; `[]` when `used` is `null`.
 * Reported only: a non-empty `unexpected` changes no verdict or stop reason.
 * @param {string[]} effectiveTools
 * @param {object[]} denied
 * @param {string[]|null} [used]  omitted/non-array = not reported (`null`).
 */
export function buildIsolationEnvelope(effectiveTools, denied, used) {
  const tools = Array.isArray(effectiveTools) ? effectiveTools : [];
  const usedList = Array.isArray(used) ? [...new Set(used.filter((t) => typeof t === "string"))].sort() : null;
  return {
    tools,
    denied: Array.isArray(denied) ? denied : [],
    used: usedList,
    unexpected: usedList === null ? [] : usedList.filter((t) => !isToolGranted(t, tools)),
  };
}

/**
 * Per-run isolation bookkeeping shared by score.mjs, spawn.mjs and junction.mjs
 * (internal: deliberately not re-exported from the package entry point).
 *
 * The single merge point for the three steps each execution plane repeats
 * around every complete() response: merge adapter-reported denials
 * (`res.deniedToolCalls`) into the run's denial log, feed the tools-used
 * accumulator (panelist#278), and build the locked `isolation` envelope at the
 * end. `envelope()` merges the gate's own denials (recorded by gate.check(),
 * read lazily when `envelope()` is called) first, then the reported ones.
 *
 * `record(res, reviewer)` takes ANY response, usable or not, and tolerates a
 * null/undefined `res`: reported denials from every attempt are kept (a failed
 * attempt that reported a denied tool call is still a denied attempt), and a
 * missing or unreporting response nulls `isolation.used`.
 *
 * @param {{ tools: string[], denied: object[] }} gate  from createToolGate.
 * @returns {{ record: (res: object|null|undefined, reviewer: string) => void, envelope: () => object }}
 */
export function createIsolationTracker(gate) {
  const reportedDenied = [];
  const toolsUsed = createToolsUsedAccumulator();
  return {
    record(res, reviewer) {
      toolsUsed.add(res);
      const reported = res && Array.isArray(res.deniedToolCalls) ? res.deniedToolCalls : [];
      for (const entry of reported) {
        const denial = normalizeReportedDenial(entry, reviewer);
        if (denial) reportedDenied.push(denial);
      }
    },
    envelope() {
      return buildIsolationEnvelope(gate.tools, [...gate.denied, ...reportedDenied], toolsUsed.used());
    },
  };
}

/**
 * Accumulate the `isolation.tools` of several per-persona records into the
 * panel-level `isolation.tools` — the EFFECTIVE set the verdict was produced
 * under (PANEL_VERDICT_SPEC 1.2, zenodotus#82).
 *
 * Read the top-level value as the effective set applied uniformly across
 * reviewers — NOT as a union across differentiated per-reviewer allowlists.
 * panelist has no per-reviewer allowlist configuration: createToolGate derives
 * the allowlist from `opts.tools` alone, and the `reviewer` it also takes is
 * used only to attribute denials (see recordDenial). Two reviewers under one
 * config therefore always resolve to identical allowlists, so there is no
 * per-reviewer differentiation for a union to range over.
 *
 * The accumulate-across-records behaviour is still correct and unchanged: a
 * provider may grant a different set per CALL, and accumulating those granted
 * sets is precisely what keeps the panel-level value the effective set the
 * verdict was produced under. Each per-call record still carries its own
 * `isolation.tools`.
 *
 * @param {Array<{isolation?: {tools?: string[]}}>} records
 * @returns {string[]}
 */
export function unionTools(records) {
  const set = new Set();
  for (const r of records || []) {
    const tools = r && r.isolation && Array.isArray(r.isolation.tools) ? r.isolation.tools : [];
    for (const t of tools) set.add(t);
  }
  return [...set];
}
