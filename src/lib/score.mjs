// score.mjs — cross-model persona scoring harness (ported from an internal persona-review engine).
//
// Given a candidate artifact, a persona list, and a RUBRIC (axes + kill axes +
// kill floor + cut threshold), it runs each persona x model pairing, parses
// robustly, aggregates, and returns a verdict. The model PANEL is INJECTED — the
// provider layer is a thin adapter, so it can sit on PromptFoo/LiteLLM later
// without any live-provider dependency bundled here. Nothing in this module
// reaches the network. Tests inject an instant mock panel; CI needs no secrets.
//
// The cross-model >=2-provider guarantee (`crossModel`) and the kill-floor
// verdict logic are preserved from the source engine.
//
// ADAPTER CONTRACT (a "panelist" / "client"):
//   { model: string, complete: async ({ prompt, maxTokens, temperature, tools }) =>
//       { ok: true, text: string, model?: string, deniedToolCalls?: array, toolsUsed?: string[] } | { ok: false, reason?: string },
//     temperature?: number, maxTokens?: number }
//
// PER-ENTRY temperature/maxTokens (panelist#144): an entry may declare its own
// `temperature`/`maxTokens`, which scoreCandidate then sends to THAT entry's
// complete() calls instead of the run-level deps.temperature/deps.maxTokens —
// for a panel member whose provider rejects (or requires) a value the rest of
// the panel doesn't. Checked via `"temperature" in entry`, so an entry may set
// `temperature: undefined` to suppress the field for itself entirely rather
// than inherit the run default. Entries that omit the property are unaffected.
//
// Isolation (panelist#72/#77): deny by default via deps.tools/deps.toolGate
// (isolation.mjs's createToolGate), same posture as spawn.mjs/junction.mjs. The
// returned `isolation: { tools, denied, used, unexpected }` envelope is honest —
// it reflects what was actually forwarded and denied, not just what was
// requested. `toolsUsed` (panelist#278) is the adapter's optional report of the
// tool ids it actually invoked in one call; `isolation.used` is the union across
// every model call in the run, or `null` if any call (including a failed one)
// did not report, and `isolation.unexpected` lists the reported tools outside
// the allowlist. The neutral/heuristic-fallback path stays `{ tools: [],
// denied: [], used: [], unexpected: [] }` unconditionally.
//
// PUBLIC API
//   score(candidate, personas, rubric, deps)  -> evaluation (alias scoreCandidate)
//   rankCandidatesWith(candidates, personas, rubric, deps) -> { shortlist, cut, honesty }
//   extractScore(text, axes)         robust JSON score parser
//   extractJsonObject(text)          generic first-balanced-object parser
//   buildEvalPrompt({...})           default prompt builder (overridable via deps)
//   fenceArtifact(text)              wrap untrusted text in an unbreakable """ fence (panelist#82)
//   normalizeRubric(rubric)          fill rubric defaults
//   createLimiter(max)               tiny promise-concurrency limiter
//   decideVerdict(aggregate, rubric) keep/cut decision from an aggregate and a rubric
//   providerOf(modelId)              provider family of a model id (cross-model check)
//   quorumRequired(panelSize, quorum) minimum reporting panelists for a derived verdict
//   renderPersona(persona)           render a behavioural persona block for a prompt
//   FAILURE_SAMPLE_LIMIT             max entries kept in a result's failureSample
//   FAILURE_REASON_MAX_CHARS         max characters kept of each failure reason
//
// Every evaluation this module returns (scoreCandidate/score, including the
// neutralFallback path) is auto-stamped via honesty.mjs's `stampHonesty`
// (panelist#6), which resolves the LIVE register header: a custom `usage` passed
// to registerPersonas({ usage }) comes first, followed by the standard
// USAGE_HEADER caveat; with no custom usage registered the result is the
// standard USAGE_HEADER. Same resolution as spawn, junction and calibrate.

// ── Rubric normalization ────────────────────────────────────────────────────

import { createToolGate, buildIsolationEnvelope, createIsolationTracker } from "./isolation.mjs";
import { stampHonesty } from "./honesty.mjs";

const DEFAULT_AXES = ["resonance", "clarity", "credibility", "scrollStop"];
const DEFAULT_CUT_THRESHOLD = 5.0;
const DEFAULT_KILL_FLOOR = 4.0;
const DEFAULT_CONCURRENCY = 8;

// SCORE_MAX_TOKENS (panelist#85, PAN-09) is deliberately tighter than spawn.mjs's
// and junction.mjs's DEFAULT_MAX_TOKENS (1024): the scoring plane only needs a
// small fixed-shape JSON object back (axis scores + a one-line note), while
// spawn/junction personas produce free-text reactions that can legitimately run
// longer. This divergence is a PRODUCT DECISION explicitly deferred by #85 — do
// NOT silently unify the two. Both are now overridable via deps.maxTokens /
// deps.temperature (see scoreCandidate below); previously they were hardcoded.
const SCORE_MAX_TOKENS = 512;
const DEFAULT_TEMPERATURE = 0;

// failureSample (panelist#249): at most FAILURE_SAMPLE_LIMIT failed cells are
// described on the result, each reason capped at FAILURE_REASON_MAX_CHARS
// (including the trailing "…").
export const FAILURE_SAMPLE_LIMIT = 5;
export const FAILURE_REASON_MAX_CHARS = 200;

// Coerce whatever an adapter (or a thrown value) supplied into a bounded,
// redacted string. Never throws. Never uses reply text. Any occurrence of the
// prompt or the candidate text is replaced BEFORE truncation.
function sanitizeReason(raw, fallback, prompt, candidateText) {
  let reason;
  if (typeof raw === "string") reason = raw;
  else if (raw === null || raw === undefined) reason = "";
  else if (typeof raw === "object") reason = typeof raw.message === "string" ? raw.message : "non-string reason";
  else {
    try {
      reason = String(raw);
    } catch {
      reason = "non-string reason";
    }
  }
  if (reason.trim() === "") reason = fallback;
  for (const secret of [prompt, candidateText]) {
    if (typeof secret === "string" && secret !== "") reason = reason.split(secret).join("[redacted]");
  }
  return reason.length > FAILURE_REASON_MAX_CHARS ? reason.slice(0, FAILURE_REASON_MAX_CHARS - 1) + "…" : reason;
}

// The neutral score stamped on every axis when the WHOLE panel fails and no
// custom fallback is supplied. Named here so its collision with
// DEFAULT_CUT_THRESHOLD (both 5) is visible at the point of definition: a
// neutral 5 on every axis aggregates to overall 5, and `decideVerdict` cuts
// only on `overall < cut_threshold`, so `5 < 5` is false. DERIVING the fallback
// verdict from these scores therefore returned "keep" on a total provider
// outage — a fail-OPEN pre-filter (panelist#80). The fallback verdict is now
// pinned to FALLBACK_VERDICT rather than derived, so a dead panel fails CLOSED.
const NEUTRAL_FALLBACK_SCORE = 5;
const FALLBACK_VERDICT = "cut";

// QUORUM (panelist#167). panelist#80 pinned the endpoint and left the slope: the
// fail-closed branch above fires only when the WHOLE panel fails
// (`byPersona.length === 0`). One panelist short of that
// (`panelistsFailed === panelSize - 1`) the verdict was still DERIVED from
// whoever survived — and a lone survivor returning neutral 5s hits the same
// `5 < 5 === false` boundary, so a 19-of-20 provider outage returned "keep".
//
// DEFAULT_QUORUM is the fraction of the panel that must report before a derived
// verdict is trusted. The requirement is STRICT (`> quorum × panelSize`, i.e.
// `floor(panelSize × quorum) + 1`, clamped to panelSize), so the default 0.5
// means a STRICT MAJORITY of the attempted panel:
//
//   panelSize 1 -> 1   a deliberately-configured solo panel is a FULL panel and
//                      keeps deriving its verdict; quorum is about UNEXPECTED
//                      attrition, not panel size.
//   panelSize 2 -> 2   a lone survivor of a pair is below quorum. That case also
//                      silently drops `crossModel` to false — the module already
//                      treats a single-provider result as degraded.
//   panelSize 3 -> 2   2-of-3 is a real panel; its verdict is unchanged.
//   panelSize 20 -> 11
//
// Majority rather than "at least half" because it closes
// `panelistsFailed === panelSize - 1` uniformly for every panelSize >= 2, which
// is the reported condition. Configurable per-rubric via `quorum` (0 disables
// the floor; 1 demands the whole panel) through normalizeRubric, alongside
// cut_threshold. Note that `quorum: 0` cannot reopen panelist#80: the
// whole-panel branch pins FALLBACK_VERDICT before the quorum check runs.
const DEFAULT_QUORUM = 0.5;
const BELOW_QUORUM_NOTE =
  "panel below quorum — too few panelists reported to trust a derived verdict; REQUIRES HUMAN REVIEW, never auto-publish";

/**
 * How many panelists must report for a derived verdict to be trusted.
 * Strictly more than `quorum` of the panel, clamped to the panel size so
 * `quorum: 1` stays satisfiable, and floored at 1 so an empty requirement is
 * never produced for a non-empty panel.
 * @param {number} panelSize
 * @param {number} quorum  fraction in [0, 1]
 * @returns {number}
 */
export function quorumRequired(panelSize, quorum) {
  const n = Number.isFinite(panelSize) && panelSize > 0 ? Math.floor(panelSize) : 0;
  if (n === 0) return 0;
  const q = Number.isFinite(quorum) && quorum >= 0 && quorum <= 1 ? quorum : DEFAULT_QUORUM;
  return Math.min(n, Math.max(1, Math.floor(n * q) + 1));
}

/**
 * A tiny promise-concurrency limiter. Returns `run(fn)` that defers `fn` until
 * fewer than `max` tasks are in flight. Bounds the persona x panelist fan-out.
 */
export function createLimiter(max) {
  const cap = Number.isFinite(max) && max > 0 ? Math.floor(max) : DEFAULT_CONCURRENCY;
  let active = 0;
  const queue = [];
  const pump = () => {
    if (active >= cap || queue.length === 0) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(fn)
      .then(
        (v) => { active--; resolve(v); pump(); },
        (e) => { active--; reject(e); pump(); },
      );
  };
  return (fn) =>
    new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      pump();
    });
}

/**
 * Fill a rubric with safe defaults. Invalid values fall back to defaults and
 * never throw, with ONE exception (panelist#244): a `killAxes` entry that is
 * not in the (resolved) `axes` throws a descriptive Error, because such a kill
 * would otherwise be silently ignored.
 */
export function normalizeRubric(rubric = {}) {
  const r = rubric || {};
  const isPlainObject = (v) => v && typeof v === "object" && !Array.isArray(v);
  // Object-form `axes` supplies the descriptions. On a second pass (the output
  // of normalizeRubric fed back in) `axes` is already an array, so keep an
  // incoming `axisDescriptions` plain object to stay idempotent (panelist#234).
  const axisDescriptions = isPlainObject(r.axes)
    ? r.axes
    : Array.isArray(r.axes) && isPlainObject(r.axisDescriptions)
      ? r.axisDescriptions
      : null;
  const axes = Array.isArray(r.axes)
    ? r.axes
    : axisDescriptions
      ? Object.keys(axisDescriptions)
      : DEFAULT_AXES;
  const killAxes = Array.isArray(r.killAxes) ? r.killAxes : [];
  for (const k of killAxes) {
    if (!axes.includes(k)) {
      throw new Error(
        `rubric killAxes entry ${JSON.stringify(k)} is not one of the rubric axes (valid axes: ${axes.map((a) => JSON.stringify(a)).join(", ")})`,
      );
    }
  }
  const killFloor = Number.isFinite(r.killFloor) ? r.killFloor : DEFAULT_KILL_FLOOR;
  const cut_threshold = Number.isFinite(r.cut_threshold) ? r.cut_threshold : DEFAULT_CUT_THRESHOLD;
  // quorum (panelist#167): fraction of the panel that must report before a
  // derived verdict is trusted. Out-of-range or non-finite values fall back to
  // the default rather than throwing, consistent with every other field here.
  const quorum =
    Number.isFinite(r.quorum) && r.quorum >= 0 && r.quorum <= 1 ? r.quorum : DEFAULT_QUORUM;
  // requireEveryPersona (panelist#245): opt-in. When true, a persona with zero
  // successful calls forces the verdict to "cut". Non-boolean -> false.
  const requireEveryPersona = r.requireEveryPersona === true;
  return { axes, killAxes, killFloor, cut_threshold, quorum, requireEveryPersona, axisDescriptions };
}

// ── Default prompt construction (overridable via deps.buildPrompt) ────────────

// Zero-width space (U+200B) used to break up runs of `"` so an untrusted
// artifact can never reproduce the literal `"""` fence delimiter.
const ZERO_WIDTH_SPACE = "​";

/**
 * Fence untrusted artifact/content text with `"""` delimiters, NEUTRALIZING any
 * internal occurrence of the fence delimiter first (panelist#82). Without this,
 * an artifact whose text contains `"""` can close its own fence early and let
 * whatever follows (an injected instruction, or — worst case, on the SCORE
 * plane — forged axis JSON) flow past the intended containment and reach the
 * model as if it were part of the prompt scaffold rather than untrusted input.
 *
 * Neutralization: any run of 3-or-more double-quote characters has a
 * zero-width space inserted between each quote, so the run can no longer match
 * `"""` as a substring. This is deterministic (no random delimiter — tests must
 * be reproducible) and visually lossless: a model (and a human) still sees the
 * same quote characters, just with an invisible break inserted between them.
 * A leading or trailing `"` is also separated from its fence by a zero-width
 * space, so edge quotes cannot merge with the fence into a longer run.
 * After neutralization, the returned string starts with exactly `"""` followed
 * by a non-quote character, ends likewise, and contains no other `"""`.
 *
 * @param {*} text  untrusted text (coerced to a string; null/undefined -> "").
 * @returns {string} `"""<neutralized text>"""`
 */
export function fenceArtifact(text) {
  let safe = String(text ?? "").replace(/"{3,}/g, (m) => m.split("").join(ZERO_WIDTH_SPACE));
  // Edge quotes would merge with the adjacent fence (`"""` + `"x` reads as a run of 4),
  // moving the fence boundary. Pad a leading/trailing `"` with a zero-width space.
  if (safe.startsWith('"')) safe = ZERO_WIDTH_SPACE + safe;
  if (safe.endsWith('"')) safe += ZERO_WIDTH_SPACE;
  return `"""${safe}"""`;
}

/** Render a behavioural persona (caresAbout / rewards / punishes / quitsWhen). */
export function renderPersona(p) {
  const block = (label, items) => {
    const lines = (items || []).map((c) => `    - ${c}`).join("\n");
    return [`  ${label}:`, lines || "    - (none stated)"].join("\n");
  };
  return [
    `PERSONA: ${p.name || p.id} — ${p.role || ""}`,
    block("Cares about", p.caresAbout),
    block("Rewards", p.rewards),
    block("Punishes", p.punishes),
    block("Quits when", p.quitsWhen),
    p.lens ? `  Lens: ${p.lens}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function rubricText(norm) {
  const lines = ["Score the artifact FROM THIS PERSONA'S POINT OF VIEW on these axes, 0-10 (higher is better):"];
  for (const axis of norm.axes) {
    const desc = norm.axisDescriptions ? norm.axisDescriptions[axis] : "";
    lines.push(`  - ${axis}:${desc ? " " + desc : ""}`);
  }
  return lines.join("\n");
}

function jsonContract(norm) {
  const fields = norm.axes.map((a) => `"${a}": <0-10>`).join(", ");
  return [
    "Reply with ONLY a JSON object (no prose, no markdown fences):",
    `{ ${fields}, "note": "<one short line>" }`,
  ].join("\n");
}

/**
 * Default eval prompt. Override entirely via deps.buildPrompt({ persona,
 * candidate, rubric, intro }).
 */
export function buildEvalPrompt({ persona, candidate, rubric, intro }) {
  const norm = normalizeRubric(rubric);
  const cand = candidate || {};
  return [
    intro ||
      "You are a synthetic audience persona evaluating a draft. Judge ONLY as this persona would. Be a tough but fair floor: kill contextless or fabricated-smelling content, reward grounded, attention-earning substance.",
    "",
    renderPersona(persona),
    "",
    "UNDER REVIEW:",
    fenceArtifact(cand.text != null ? cand.text : ""),
    cand.channel ? `(channel: ${cand.channel}; format: ${cand.format || "?"})` : "",
    "",
    rubricText(norm),
    "",
    jsonContract(norm),
  ]
    .filter(Boolean)
    .join("\n");
}

// ── Robust JSON parsing ──────────────────────────────────────────────────────

function clampScore(v) {
  // A blank / whitespace-only string is MISSING, not 0: Number("") is 0
  // (panelist#247). Fraction formats such as "7/10" stay NaN -> missing.
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  if (n < 0) return 0;
  if (n > 10) return 10;
  return n;
}

function tryJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

function sliceBalanced(s, open, close) {
  const start = s.indexOf(open);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * Extract the first balanced JSON object from model text, tolerating ```json
 * fences and surrounding prose. Returns the parsed object, or null.
 */
export function extractJsonObject(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  let body = text.trim();
  // NOTE: no `\s*` before the lazy group — that quantifier pair is ambiguous and
  // gives polynomial backtracking on an unterminated fence followed by a long
  // whitespace run (CodeQL js/polynomial-redos, alert 10; panelist#122). It is
  // also redundant: `fence[1].trim()` below strips the same leading whitespace.
  const fence = body.match(/```(?:json)?([\s\S]*?)```/i);
  if (fence) body = fence[1].trim();
  let obj = tryJson(body);
  if (obj === undefined) {
    const sliced = sliceBalanced(body, "{", "}");
    if (sliced !== null) obj = tryJson(sliced);
  }
  if (obj === undefined || obj === null || typeof obj !== "object") return null;
  return obj;
}

/**
 * Extract a score object {<axis>..., note} from a model reply. Returns null when
 * no usable object with at least one axis is found.
 */
export function extractScore(text, axes = DEFAULT_AXES) {
  const obj = extractJsonObject(text);
  if (!obj) return null;
  const score = {};
  let any = false;
  for (const axis of axes) {
    const v = clampScore(obj[axis]);
    score[axis] = v;
    if (v !== null) any = true;
  }
  if (!any) return null;
  score.note = typeof obj.note === "string" ? obj.note.trim() : "";
  return score;
}

// ── Provider bucketing for the cross-model guarantee ─────────────────────────

/**
 * Bucket a model id into a provider for the cross-model guarantee.
 *
 * Known vendors are matched by substring (anthropic/claude, openai/gpt,
 * google/gemini/gemma, meta/llama, mistral/mixtral, xai/grok); the OpenAI
 * o-series (`o1`, `o3`, `o4`, ...) is matched only when anchored at the start
 * of the id's last `/` segment (`/^o\d/`), so unrelated ids are not captured.
 *
 * An unrecognized id never maps to its own full id (that made two models from
 * one vendor look cross-model, panelist#235). Rule: if the id has a `/`, the
 * vendor prefix before the first `/` is the provider (e.g. `acme/foo` ->
 * `acme`); a bare unrecognized id maps to `"unknown"`. `"unknown"` is a single
 * bucket, so any number of bare unrecognized ids count as ONE provider.
 *
 * @param {*} modelId
 * @returns {string}
 */
export function providerOf(modelId) {
  const m = String(modelId || "").toLowerCase();
  const tail = m.slice(m.lastIndexOf("/") + 1);
  if (m.includes("claude") || m.includes("anthropic")) return "anthropic";
  if (m.includes("gpt") || m.includes("openai") || /^o\d/.test(tail)) return "openai";
  if (m.includes("gemini") || m.includes("gemma") || m.includes("google")) return "google";
  if (m.includes("llama")) return "meta";
  if (m.includes("mistral") || m.includes("mixtral")) return "mistral";
  if (m.includes("grok")) return "xai";
  const slash = m.indexOf("/");
  if (slash > 0) return m.slice(0, slash);
  return "unknown";
}

function spansMultipleProviders(modelIds) {
  return new Set(modelIds.map(providerOf)).size >= 2;
}

// ── Core scoring ─────────────────────────────────────────────────────────────

// RETRY defaults (panelist#246): 2 retries = up to 3 attempts per failing cell,
// exponential backoff 200ms, 400ms. Invalid deps values fall back to these.
const DEFAULT_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 200;
function normalizeRetries(v) {
  return Number.isInteger(v) && v >= 0 ? v : DEFAULT_RETRIES;
}
function normalizeRetryDelayMs(v) {
  return Number.isFinite(v) && v >= 0 ? v : DEFAULT_RETRY_DELAY_MS;
}

/**
 * Score a candidate across a cross-model persona panel against a rubric.
 *
 * @param {object} candidate  { text, ... }
 * @param {object[]} personas
 * @param {object} rubric
 * @param {object} deps
 *   @param {Array<{model,complete}>} deps.panel   REQUIRED injected panel/clients.
 *   @param {function} [deps.buildPrompt]          override the default prompt builder.
 *   @param {string}   [deps.intro]                domain intro line.
 *   @param {function} [deps.fallback]             whole-panel-failure fallback.
 *   @param {number}   [deps.concurrency]
 *   @param {function} [deps.limiter]
 *   @param {number}   [deps.retries]       extra attempts per failed cell (default 2; panelist#246).
 *   @param {number}   [deps.retryDelayMs]  base backoff, doubled per retry (default 200; panelist#246).
 *   @param {string[]|null} [deps.tools]    explicit tool allowlist forwarded to every complete() call
 *     (exact ids, no wildcards; omitted = none granted). Ignored when deps.toolGate is given.
 *   @param {object}   [deps.toolGate]      share one isolation.mjs createToolGate() gate (and its
 *     denied log) across calls instead of building one from deps.tools.
 *   @param {number}   [deps.maxTokens]     override SCORE_MAX_TOKENS (panelist#85).
 *   @param {number}   [deps.temperature]   override DEFAULT_TEMPERATURE (panelist#85). A panel
 *     entry's own `temperature` (declared as a property on the entry itself, panelist#144) takes
 *     precedence over this for that entry's calls only.
 * @returns {Promise<object>}
 */
export async function scoreCandidate(candidate, personas, rubric, deps = {}) {
  const cand = candidate || { text: "" };
  const people = Array.isArray(personas) ? personas : [];
  const panel = Array.isArray(deps.panel) ? deps.panel : [];
  if (panel.length === 0) {
    throw new Error(
      "panelist score: inject a model panel (deps.panel: [{ model, complete }]). " +
        "No live provider is bundled — pass a mock in tests, or a PromptFoo/LiteLLM adapter in production.",
    );
  }
  const norm = normalizeRubric(rubric);
  const buildPrompt = deps.buildPrompt || buildEvalPrompt;

  // Isolation (panelist#72/#77): deny by default, same posture as spawn.mjs and
  // runJunctionLoop. A caller may share one gate (deps.toolGate); otherwise
  // scoreCandidate builds its own from deps.tools, defaulting to [] when omitted.
  const gate = deps.toolGate || createToolGate({ tools: deps.tools, reviewer: "score" });
  // toolsUsed (panelist#278): every attempt's response goes through the tracker,
  // so a failed or unreporting call makes isolation.used null rather than partial.
  const isolationTracker = createIsolationTracker(gate);

  const byPersona = [];
  const modelRows = new Map();
  let panelistsFailed = 0;

  const run = deps.limiter || createLimiter(deps.concurrency || DEFAULT_CONCURRENCY);
  const tasks = [];
  for (const persona of people) {
    const prompt = buildPrompt({ persona, candidate: cand, rubric: norm, intro: deps.intro });
    for (const panelist of panel) {
      tasks.push({ persona, panelist, prompt });
    }
  }
  const maxTokens = deps.maxTokens ?? SCORE_MAX_TOKENS;
  const temperature = deps.temperature ?? DEFAULT_TEMPERATURE;
  // PANELIST#144: a cross-model panel can mix a provider that rejects an
  // explicit temperature/maxTokens (e.g. a reasoning model locked to its own
  // default) with providers that accept the run-level value. A panel entry
  // may declare its OWN `temperature`/`maxTokens`, taking precedence over the
  // run-level default for that entry only — checked via `in`, not `??`, so an
  // entry can deliberately set `temperature: undefined` to suppress the field
  // entirely rather than inherit the run default.
  // RETRIES (panelist#246). Each persona x model cell gets up to `retries + 1`
  // attempts; a cell is retried on a transport failure (throw, ok !== true,
  // non-string text) AND on an unparsable reply. EVERY attempt goes through
  // `run()` separately and the backoff sleep happens OUTSIDE it, so a waiting
  // cell never holds a limiter slot and concurrency stays bounded.
  const retries = normalizeRetries(deps.retries);
  const retryDelayMs = normalizeRetryDelayMs(deps.retryDelayMs);
  let attempts = 0;
  const attemptCell = (t) =>
    run(async () => {
      attempts++;
      try {
        const taskMaxTokens = "maxTokens" in t.panelist ? t.panelist.maxTokens : maxTokens;
        const taskTemperature = "temperature" in t.panelist ? t.panelist.temperature : temperature;
        return await t.panelist.complete({ prompt: t.prompt, maxTokens: taskMaxTokens, temperature: taskTemperature, tools: gate.tools });
      } catch (err) {
        // The thrown message is kept (as `thrown`) for failureSample (panelist#249).
        return { ok: false, reason: "threw", thrown: err };
      }
    });
  const runCell = async (t) => {
    let out;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0 && retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** (attempt - 1)));
      }
      const res = await attemptCell(t);
      // Every attempt, usable or not, feeds the tools-used report and has its
      // adapter-reported denials (res.deniedToolCalls) merged, so a denied call on
      // a failed attempt is not lost to a clean-looking retry.
      isolationTracker.record(res, t.persona.id || t.persona.name || "persona");
      if (res && res.ok === true && typeof res.text === "string") {
        const score = extractScore(res.text, norm.axes);
        out = score ? { res, score } : { res, cause: "unparsable" };
      } else {
        out = { res, cause: "transport" };
      }
      if (!out.cause) break;
    }
    return out;
  };
  const settled = await Promise.all(tasks.map(runCell));

  // failuresByCause (panelist#85, PAN-16) splits WHY a panelist didn't report a
  // score: "transport" is a client/network-level failure (no usable res.text at
  // all); "unparsable" is a reply that CAME BACK but extractScore couldn't parse
  // it — the bucket a maxTokens-truncated reply lands in (a cut-off JSON object
  // fails to parse). Distinguishing the two is why this counter and PAN-09's
  // maxTokens knob are fixed together: a caller who sees unparsable failures
  // climb has a concrete first lever (deps.maxTokens) to try.
  const failuresByCause = { transport: 0, unparsable: 0 };
  // failureSample (panelist#249): first FAILURE_SAMPLE_LIMIT failed cells in
  // task order; reasons reflect each cell's FINAL attempt.
  const failureSample = [];

  for (let i = 0; i < tasks.length; i++) {
    const { persona, panelist } = tasks[i];
    const modelId = panelist.model || "unknown";
    const { res, score, cause } = settled[i];
    if (cause) {
      panelistsFailed++;
      failuresByCause[cause]++;
      if (failureSample.length < FAILURE_SAMPLE_LIMIT) {
        const t = tasks[i];
        let raw;
        let fallbackReason;
        if (cause === "unparsable") {
          fallbackReason = "unparsable reply";
        } else if (res && typeof res === "object" && "thrown" in res) {
          raw = res.thrown;
          fallbackReason = "threw";
        } else {
          raw = res ? res.reason : undefined;
          fallbackReason = "no usable text";
        }
        failureSample.push({
          persona: persona.id || persona.name || "persona",
          model: (res && typeof res.model === "string" && res.model) || modelId,
          cause,
          reason: cause === "unparsable" ? fallbackReason : sanitizeReason(raw, fallbackReason, t.prompt, cand.text),
        });
      }
      continue;
    }
    const overall = axisMean(score, norm.axes);
    const row = {
      persona: persona.id || persona.name || "persona",
      personaName: persona.name || persona.id || "persona",
      model: res.model || modelId,
      note: score.note || "",
    };
    for (const axis of norm.axes) row[axis] = score[axis];
    byPersona.push(row);
    const key = res.model || modelId;
    if (!modelRows.has(key)) modelRows.set(key, []);
    modelRows.get(key).push(overall);
  }

  // personasMissing (panelist#245): persona ids (same id form as
  // byPersona[].persona) with zero successful calls, in input order.
  const personaId = (p) => p.id || p.name || "persona";
  const reportedIds = new Set(byPersona.map((r) => r.persona));
  const personasMissing = [...new Set(people.map(personaId))].filter((id) => !reportedIds.has(id));

  if (byPersona.length === 0) {
    const fb = deps.fallback || neutralFallback;
    const raw = fb(cand, panelistsFailed, norm, { panelSize: tasks.length, failuresByCause });
    // A custom deps.fallback replaces neutralFallback wholesale, including its
    // honesty stamp — post-process through stampHonesty here so the caller's
    // callback can't accidentally drop the caveat (panelist#81, PAN-03).
    // stampHonesty is idempotent, so the built-in neutralFallback path (already
    // stamped) is unaffected. Same live-register usage resolution neutralFallback uses.
    //
    // PIN, don't derive (panelist#176). byPersona.length === 0 means zero
    // panelists produced a usable score — there is no information in that
    // state from which any verdict but FALLBACK_VERDICT can be honestly
    // derived. A custom fallback's own `verdict` (a passing "keep", an
    // off-vocabulary string, or an omitted field entirely) is OVERWRITTEN
    // here unconditionally; the built-in neutralFallback already returns
    // FALLBACK_VERDICT, so this is a no-op on that path. Every other field —
    // scores, note, fallback, arbitrary caller keys — passes through
    // untouched; only `verdict` and `aggregate.overall` are touched, not the
    // whole object (panelist#176 AC2). The `aggregate.overall` default below
    // closes the same-path crash where a custom fallback omitting `aggregate`
    // (or emitting a non-finite `overall`) previously threw inside
    // rankCandidatesWith's sort (panelist#176 AC3).
    return stampHonesty(
      {
        ...raw,
        verdict: FALLBACK_VERDICT,
        // Stamped here so a custom deps.fallback can't omit or falsify them
        // (panelist#245): on total outage every persona is missing.
        personasMissing,
        failureSample,
        verdictReason: "total-outage",
        // Completeness (panelist#246), stamped for the same reason.
        complete: false,
        incompleteReason: "total-outage",
        attempts,
        aggregate: {
          ...(raw && raw.aggregate),
          overall: Number.isFinite(raw?.aggregate?.overall) ? raw.aggregate.overall : 0,
        },
        // Stamped from the raw aggregate (panelist#247) so it is always present.
        axesMissing: norm.axes.filter((a) => !Number.isFinite(raw?.aggregate?.[a])),
      },
    );
  }

  const aggregate = aggregateAxes(byPersona, norm.axes);
  // axesMissing (panelist#247): axes with no value in any reply.
  const axesMissing = norm.axes.filter((a) => !Number.isFinite(aggregate[a]));
  const byModel = {};
  for (const [model, overalls] of modelRows) byModel[model] = round2(mean(overalls));

  // QUORUM FLOOR (panelist#167). Below quorum the verdict is PINNED to
  // FALLBACK_VERDICT rather than derived from whoever survived — the same
  // fail-closed posture panelist#80 gave a totally dead panel, now covering
  // partial attrition too. The survivors' scores and aggregate are still
  // reported for human context; only the machine-readable verdict is pinned.
  // decideVerdict itself is untouched, so panels that DO meet quorum behave
  // exactly as before.
  const required = quorumRequired(tasks.length, norm.quorum);
  const quorumMet = byPersona.length >= required;
  // Precedence: below-quorum > persona-missing > score (total-outage returned
  // above). The persona-missing override lives here, not in decideVerdict.
  const forcePersonaCut = quorumMet && norm.requireEveryPersona && personasMissing.length > 0;
  const verdictReason = !quorumMet ? "below-quorum" : forcePersonaCut ? "persona-missing" : "score";

  // Completeness (panelist#246), computed AFTER retries are exhausted. This is
  // reporting only; the verdict rules above are unchanged.
  const incompleteReason = !quorumMet
    ? "below-quorum"
    : panelistsFailed > 0 || personasMissing.length > 0
      ? "partial"
      : null;

  // Stamped via stampHonesty with no explicit usage, so the live register header
  // (a custom `usage` from registerPersonas) is composed in, same as spawn,
  // junction and calibrate.
  return stampHonesty({
    candidate: cand,
    scores: { byPersona, byModel },
    aggregate,
    // axesMissing (panelist#247): axes aggregated to null ([] when none).
    axesMissing,
    verdict: !quorumMet
      ? FALLBACK_VERDICT
      : forcePersonaCut
        ? "cut"
        : decideVerdict(aggregate, norm),
    // verdictReason (panelist#245): why the verdict is what it is.
    verdictReason,
    // complete / incompleteReason (panelist#246): false when any cell still
    // failed after retries; incompleteReason says how badly. A "below-quorum"
    // or "total-outage" cut is an outage artefact, not a judgment of the candidate.
    complete: incompleteReason === null,
    incompleteReason,
    // attempts: total adapter calls made (first tries + retries).
    attempts,
    // personasMissing: persona ids with zero successful calls ([] when all reported).
    personasMissing,
    // failureSample (panelist#249): bounded, redacted reasons for failed cells.
    failureSample,
    // quorum: the panel-attrition envelope behind the verdict above. `met:false`
    // means the verdict was pinned closed, not derived.
    quorum: {
      required,
      reported: byPersona.length,
      panelSize: tasks.length,
      fraction: norm.quorum,
      met: quorumMet,
      ...(quorumMet ? {} : { note: BELOW_QUORUM_NOTE }),
    },
    crossModel: spansMultipleProviders(Object.keys(byModel)),
    panelistsFailed,
    // panelSize (panelist#85, PAN-16): total persona x panelist tasks attempted
    // this run, so a caller can tell "1 of 2 failed" from "1 of 20 failed" — the
    // failure COUNT alone doesn't carry that context.
    panelSize: tasks.length,
    // panelistsReported: how many of those tasks actually produced a usable
    // score (== byPersona.length). Together with panelSize this answers "how
    // much of the panel actually reported" without the caller re-deriving it.
    panelistsReported: byPersona.length,
    // failuresByCause splits the panelistsFailed total by cause; see the
    // definition above the loop for what each bucket means.
    failuresByCause,
    // Isolation (panelist#72/#77): deny by default. deps.tools lets a caller
    // declare an explicit grant if their panel wraps an agentic/tool-capable
    // adapter; the gate enforces it (forwarded to every complete() call above)
    // and denied carries both the gate's own denials and any the adapter
    // self-reports via res.deniedToolCalls. A wildcard grant throws — see
    // isolation.mjs's createToolGate/resolveEffectiveTools.
    isolation: isolationTracker.envelope(),
  });
}

/** Public alias — the exported name per the panelist contract. */
export const score = scoreCandidate;

function axisMean(scoreObj, axes) {
  const vals = axes.map((a) => scoreObj[a]).filter((v) => v !== null && v !== undefined);
  return vals.length ? mean(vals) : 0;
}

function aggregateAxes(byPersona, axes) {
  const agg = {};
  for (const axis of axes) {
    const vals = byPersona.map((r) => r[axis]).filter((v) => v !== null && v !== undefined);
    // An axis with no values is MISSING (null), not a genuine 0 (panelist#247).
    agg[axis] = vals.length ? round2(mean(vals)) : null;
  }
  // overall = mean of the non-null axes; stays finite (0 only if every axis is
  // missing, which cannot happen while byPersona is non-empty).
  agg.overall = round2(mean(axes.map((a) => agg[a]).filter((v) => v !== null)));
  return agg;
}

/** Verdict: cut when overall < cut_threshold OR any kill axis < killFloor. */
export function decideVerdict(aggregate, rubric) {
  const norm = normalizeRubric(rubric);
  if (aggregate.overall < norm.cut_threshold) return "cut";
  for (const axis of norm.killAxes) {
    if (typeof aggregate[axis] === "number" && aggregate[axis] < norm.killFloor) return "cut";
  }
  return "keep";
}

/**
 * Whole-panel-failure fallback: neutral scores, marked, but fails CLOSED.
 * @param {object} candidate
 * @param {number} panelistsFailed
 * @param {object} rubric
 * @param {object} [shape]  panel-shape context threaded from scoreCandidate (panelist#85, PAN-16).
 *   @param {number} [shape.panelSize]         total tasks attempted this run.
 *   @param {{transport:number, unparsable:number}} [shape.failuresByCause]  failure breakdown by cause.
 */
function neutralFallback(candidate, panelistsFailed, rubric, shape = {}) {
  const norm = normalizeRubric(rubric);
  const s = NEUTRAL_FALLBACK_SCORE;
  const row = {
    persona: "fallback",
    model: "heuristic:fallback",
    note: "panel unavailable — neutral fallback; REQUIRES HUMAN REVIEW, never auto-publish",
  };
  const aggregate = {};
  for (const axis of norm.axes) {
    row[axis] = s;
    aggregate[axis] = s;
  }
  aggregate.overall = round2(mean(norm.axes.map((a) => aggregate[a])));
  return stampHonesty({
    candidate,
    scores: { byPersona: [row], byModel: { "heuristic:fallback": aggregate.overall } },
    aggregate,
    axesMissing: [],
    // Pinned to FALLBACK_VERDICT, NOT derived from the neutral scores: a total
    // panel failure must never surface a passing verdict to a programmatic gate
    // (panelist#80). The neutral 5s are still reported for human context; the
    // machine-readable verdict fails closed.
    verdict: FALLBACK_VERDICT,
    crossModel: false,
    panelistsFailed,
    // Same shape as the live-panel result (panelist#85, PAN-16): panelSize is
    // however many tasks were attempted before the whole panel failed;
    // panelistsReported is always 0 on this path by definition (byPersona was
    // empty, which is why we're here); failuresByCause carries the breakdown
    // for this all-failed run instead of a bare total.
    panelSize: Number.isFinite(shape.panelSize) ? shape.panelSize : panelistsFailed,
    panelistsReported: 0,
    failuresByCause: shape.failuresByCause || { transport: panelistsFailed, unparsable: 0 },
    // Same quorum envelope shape as the live-panel result (panelist#167). On
    // this path nobody reported, so quorum is never met by definition — the
    // verdict above is pinned for the panelist#80 reason, not this one, but the
    // field is present so both BUILT-IN paths carry it. A custom deps.fallback
    // replaces this function wholesale and is under no obligation to emit it,
    // so a consumer reading `quorum` off an arbitrary result should still guard.
    quorum: (() => {
      const size = Number.isFinite(shape.panelSize) ? shape.panelSize : panelistsFailed;
      return {
        required: quorumRequired(size, norm.quorum),
        reported: 0,
        panelSize: size,
        fraction: norm.quorum,
        met: false,
        note: BELOW_QUORUM_NOTE,
      };
    })(),
    fallback: true,
    isolation: buildIsolationEnvelope([], [], []),
  });
}

// ── Ranking ──────────────────────────────────────────────────────────────────

/**
 * Score every candidate, sort by overall desc (tie-break by first two kill axes,
 * else declared axis order), assign ranks, partition keep/cut.
 */
export async function rankCandidatesWith(candidates, personas, rubric, deps = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  const norm = normalizeRubric(rubric);
  const tieAxes = (norm.killAxes.length ? norm.killAxes : norm.axes).slice(0, 2);
  const limiter = deps.limiter || createLimiter(deps.concurrency || DEFAULT_CONCURRENCY);
  const scored = await Promise.all(
    list.map((candidate) => scoreCandidate(candidate, personas, norm, { ...deps, limiter })),
  );
  const evaluated = scored.map((evaluation, i) => ({ ...list[i], evaluation }));

  evaluated.sort((a, b) => {
    const ao = a.evaluation.aggregate;
    const bo = b.evaluation.aggregate;
    let d = bo.overall - ao.overall;
    for (const axis of tieAxes) {
      if (d !== 0) break;
      d = (bo[axis] || 0) - (ao[axis] || 0);
    }
    return d;
  });
  evaluated.forEach((e, i) => {
    e.rank = i + 1;
  });

  // The inner per-candidate `.evaluation` objects are already stamped (score()
  // above), but the returned { shortlist, cut } wrapper is itself a public
  // output surface — the cut-list product — so it gets its own stamp too
  // (panelist#81).
  return stampHonesty(
    {
      shortlist: evaluated.filter((e) => e.evaluation.verdict === "keep"),
      cut: evaluated.filter((e) => e.evaluation.verdict === "cut"),
    },
  );
}

// ── Numeric helpers ──────────────────────────────────────────────────────────

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((s, v) => s + v, 0) / arr.length;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}
