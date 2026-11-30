# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

**Pre-1.0 (0.x) semantics apply.** While panelist is at a `0.x` major version,
MINOR releases (`0.x.0`) are for breaking or behaviour-changing releases, and
PATCH releases (`0.x.y`) are reserved for backwards-compatible fixes. Once the project
reaches `1.0.0`, standard semver discipline (breaking changes only on MAJOR)
takes over.

**A fix that makes shipped code match its documented behaviour is a PATCH,**
even when the corrected output differs from before. Such entries are labelled
"Behaviour-correcting fix" so upgraders can find them. A new or changed
intended behaviour is a MINOR.

**Breaking changes are flagged.** Any release that can break existing
callers carries a `### Breaking` section naming the changed interface and
what callers must change, and a **Breaking.** banner under its version
heading. Search this file for `### Breaking` before upgrading across a
minor version.

## [Unreleased]

## [0.5.2] - 2026-11-30

### Highlights

- **Behaviour-correcting fix: a custom `usage` string now reaches `score()` output.** `registerPersonas({ usage })` was honoured by `spawn`, `runJunctionLoop` and `calibratePersonas` but not by `score()`, `rankCandidatesWith` or the neutral fallback. They now stamp it like every other plane. Callers who never register a custom `usage` see no change.
- **Behaviour-correcting fix: denials from failed `score()` attempts are now reported in `isolation.denied`.** They were silently dropped when a retry succeeded.
- **Security-relevant:** the denial-reporting fix restores the "denied attempts are reported, never swallowed" isolation invariant. A run with a denied tool call on a failed attempt previously looked clean; it no longer does.
- **Why a patch:** both items make the code do what the README and `docs/architecture.md` already promised, so this is a PATCH under the rule above. Callers with no custom `usage` and no denied tool call on a failed attempt see identical output.
- **Type-only compile break (TypeScript):** `SpawnResult.honesty`, `JunctionLoopResult.honesty` and `JunctionLoopResult.strategy` are now required in `src/index.d.ts`. Code that builds a `SpawnResult` or `JunctionLoopResult` object literal stops compiling until it supplies them; the runtime always set them, so JavaScript callers and code that only reads these types are unaffected. There is no runtime breaking change, so no `### Breaking` section.
- **Experimental surface:** none.
- **Upgrade steps:** none for readers. Supply the three fields above if you construct those literals in TypeScript.

### Fixed

- **`score()`, `rankCandidatesWith` and the neutral fallback now stamp the live register `usage`.** A custom `usage` string passed to `registerPersonas({ usage })` reached `spawn`, `runJunctionLoop` and `calibratePersonas` but not the `score` surfaces, which always stamped the static default caveat, so the README's claim that a custom `usage` is stamped on every panel output was false for them. `score.mjs` now stamps through `stampHonesty` like the other planes: your text first, then the standard caveat. A caller who never registers a custom `usage` sees no change (panelist#300).
- **`score()` no longer drops denials reported on a failed attempt.** An adapter's self-reported `deniedToolCalls` was merged into `isolation.denied` only from an attempt that returned usable text, so a denied tool call on a failed attempt was lost whenever a retry then succeeded and the run looked clean. Reported denials from every attempt are now kept, matching the "denied attempts are reported, never swallowed" invariant in `docs/architecture.md` (panelist#300).

### Changed

- **Type declarations** (`src/index.d.ts`) gained explicit fields the code already read or returned; the `[key: string]: unknown` index signatures are kept. Added: `ScoreDeps.tools` and `ScoreDeps.toolGate`, `ModelClient.maxTokens` (per-entry token cap read by `score`), `JunctionLoopResult.strategy` and `JunctionLoopResult.honesty`, `aggregateJunctionTraces(...).honesty`; `SpawnResult.honesty` is now required (it was always set). Code that reads these types is unaffected; code that constructs a `SpawnResult` or `JunctionLoopResult` literal must now supply `honesty` / `strategy` (panelist#300).
- **Release pipeline:** `.github/workflows/release.yml` pins `actions/upload-artifact` at v7.0.2 (was v7.0.1); the rest of the workflow changes in `release.yml` and `promote-main.yml` are comments and log strings only, with no change to what the jobs run or publish.
- **Docs and comments** corrected to match the code: the `node:fs` / `drift-check` I/O claim and the stop-reason list (`max-turns`) in `docs/architecture.md`; `isolation.used` and `isolation.unexpected` and the stale multi-turn "later slice" and Forward-compat history in `docs/invocation-contract.md`; the wrapper example in `.claude/agents/persona.md`; stale module comments; and references to private consumers in public files reworded generically (panelist#300).
- Internal: the per-run isolation bookkeeping repeated in `score.mjs`, `spawn.mjs` and `junction.mjs` is now one helper in `src/lib/isolation.mjs`. Not part of the public API; behaviour is unchanged (panelist#300).

## [0.5.1] - 2026-11-28

### Highlights

- **No library code changed.** `src/` is identical to `0.5.0` apart from
  `PANELIST_VERSION`; every call returns what it returned on `0.5.0`. There is
  no breaking change and nothing for a caller to update.
- **The release pipeline runs with least privilege.** This is the first
  version published by the split release workflow described under
  **Security**.
- **panelist is in maintenance:** bug and security fixes only, best effort.

### Changed

- README: panelist is now marked **in maintenance** (bug and security fixes only, best effort; no new features planned). A Status section sits near the top, replacing the old "Early." status line at the bottom (panelist#297).
- README: a one-line `npm i panelist` install now sits directly under the hero image, before the first callout, instead of after four paragraphs and two long callouts (panelist#288).

### Security

- **Release workflow least privilege.** `.github/workflows/release.yml` now
  runs as three jobs. A read-only job verifies the tag, installs, builds,
  tests and packs the tarball. A publish job, in the `release` environment,
  holds only `contents: read` and the npm OIDC identity, runs no checkout and
  no repo script, and publishes that exact tarball with provenance. A third
  job holds only `contents: write` and creates the GitHub Release. No job
  holds both write scopes, and no job holding either runs install or test
  code. The publish job uses the npm bundled with Node 24 instead of
  installing npm from the registry by version (panelist#296).

### Docs

- `docs/invocation-contract.md` and `docs/junction-contract.md` no longer call
  four internal helpers public exports, and the `0.5.0` CHANGELOG entries say
  the same; a types test pins what the package entry exports (panelist#292).
- The `0.5.0` CHANGELOG entry now names every caller-breaking change under
  **Breaking**, names TypeScript declarations and persona freezing in its
  Summary, and records the `setup-node` bump in `release.yml` (panelist#290,
  panelist#291, panelist#293).

## [0.5.0] - 2026-11-25

**Breaking.** Node.js 22 or newer is now required, rubrics with an unknown
`killAxes` entry now throw, an axis with no values now aggregates to `null`
instead of `0`, `spawn()` / `runPersona()` `dealKillers` is `null` when the
reply does not parse, registered personas are frozen (mutating one throws),
`runJunctionLoop` rejects a junction named `"bail"`, `__proto__`,
`constructor` or `prototype` and a junction `cost` that is not a finite
number above 0, `score()` retries a failing cell (up to 3 adapter calls by
default), a custom register `usage` string no longer replaces the standard
honesty caveat, and `providerOf` / `crossModel` can now report a single-vendor
panel as single-vendor (see **Breaking** below).

**Summary.** This minor release is about verdict integrity: a `score()` result
now says whether the panel it describes was complete, which personas and axes
are missing, why the verdict came out as it did, and a redacted sample of what
failed. It also drops Node 20, ships TypeScript declarations
(`src/index.d.ts`), makes registered personas frozen copies, and lands the
2026-11-24 audit fixes.

- **Breaking and behaviour changes.** Node.js `>=22` is required. A `killAxes`
  entry not in `axes` throws from `normalizeRubric` / `score()`. An axis with no
  values aggregates to `null` (no longer `0`), and a missing kill axis no longer
  cuts on its own. `dealKillers` is `null` on an unparsable reply. `score()`
  now retries a failing persona-by-model cell (up to 3 adapter calls by
  default). Registered personas are deep-frozen copies, so mutating one throws
  in strict mode. `runJunctionLoop` rejects a junction named `"bail"`,
  `__proto__`, `constructor` or `prototype`. A custom register `usage` string
  is now prepended to the standard honesty caveat instead of replacing it.
  Default verdict rules are otherwise unchanged.
- **New result fields.** Every `score()` result carries `complete`,
  `incompleteReason`, `attempts`, `personasMissing`, `verdictReason`,
  `axesMissing` and `failureSample`. `spawn()`, `runPersona()`, `score()` and
  `runJunctionLoop()` return `isolation.used` and `isolation.unexpected`
  (adapter-reported tool use). New opt-in rubric setting `requireEveryPersona`.
  TypeScript declarations (`src/index.d.ts`) now ship.
- **Experimental surface.** None.
- **Security-relevant changes.** `fenceArtifact()` keeps edge quotes from
  merging with the prompt fence, and junction ids can no longer write to
  `Object.prototype`. `failureSample` reasons are truncated and redacted (no
  reply text, echoed prompt or artifact text replaced with `[redacted]`). The
  tool-isolation docs now say plainly that the adapter enforces the allowlist.
- **Upgrade steps.**
  1. Upgrade to Node.js 22 or newer before installing 0.5.0.
  2. Fix or remove any rubric `killAxes` entry that does not name an axis in
     `axes`.
  3. Handle `null` in `aggregate[axis]` and in `dealKillers` (check
     `result.parseOk` first).
  4. Read `complete` / `incompleteReason` and `personasMissing` /
     `axesMissing` before trusting a verdict. Do not discard an incomplete
     result: it is the record of what the panel could and could not cover.
  5. If you meter adapter calls or your adapter is not idempotent, size for
     the retries or pass `deps.retries: 0`.
  6. Stop mutating personas returned by `getPersona` / `getPersonas`; register
     a new record instead. Rename any junction keyed `"bail"`.

### Breaking

- **`spawn()` / `runPersona()` `dealKillers` may now be `null`
  ([#248](https://github.com/Kromatic-Innovation/panelist/issues/248)).**
  When the reply does not parse as a JSON object, `dealKillers` is `null`
  instead of `[]`. Callers doing `result.dealKillers.length` must check
  `result.parseOk` (or null-guard) first.

- **Node.js 22 or newer is required
  ([#241](https://github.com/Kromatic-Innovation/panelist/issues/241)).**
  `engines.node` is now `>=22` (was `>=20`; Node 20 reached end of life on
  2026-04-30). CI now tests a Node 22 and 24 matrix, and the release workflow
  runs on Node 22. **Upgrade step:** upgrade to Node 22 or newer before
  installing 0.5.0. No API changed.

- **A `killAxes` entry that is not in `axes` now throws
  ([#244](https://github.com/Kromatic-Innovation/panelist/issues/244)).**
  Previously a typo in `killAxes`, or a kill axis missing from `axes`, was
  silently ignored and the kill never fired. `normalizeRubric` (and therefore
  `score()`) now throws an error naming the offending entry and the valid
  axes. This is an exception to the documented "normalization never throws"
  contract, which `docs/invocation-contract.md` now states explicitly. Callers
  must fix or remove any `killAxes` entry that does not match an axis. Only an
  explicitly supplied `killAxes` is validated; the default (`[]`) is unchanged.

- **An axis with no values now aggregates to `null`, not `0`
  ([#247](https://github.com/Kromatic-Innovation/panelist/issues/247)).**
  Previously an axis missing from every reply was reported as `0`,
  indistinguishable from a genuine `0`, and could trigger a kill or cut on no
  data. `aggregate[axis]` is now `null` for such an axis, every `score()` result
  carries `axesMissing` (the axes with no value; `[]` when none),
  `aggregate.overall` is the mean of the non-null axes, and a missing kill axis
  no longer cuts on its own. **Upgrade step:** code that reads `aggregate[axis]`
  must handle `null`.

- **Registered personas are deep-frozen copies
  ([#251](https://github.com/Kromatic-Innovation/panelist/issues/251)).**
  `registerPersonas` used to store the caller's own object, and `getPersona` /
  `getPersonas` returned it, so code could edit a registered persona in
  place. Each record is now `structuredClone`d and deep-frozen at
  registration, so assigning to a returned persona throws in strict mode
  (every ESM module). **Upgrade step:** copy a returned persona before
  changing it, or register a new record. Detail under **Changed**.

- **`runJunctionLoop` rejects reserved junction ids
  ([#251](https://github.com/Kromatic-Innovation/panelist/issues/251)).**
  A graph with a junction keyed `"bail"`, `__proto__`, `constructor` or
  `prototype` used to run (and trace aggregation let the last three write to
  `Object.prototype`). It now throws. **Upgrade step:** rename the junction.
  Detail under **Changed** and **Security**.

- **`runJunctionLoop` rejects a junction `cost` that is not a finite number
  above 0
  ([#236](https://github.com/Kromatic-Innovation/panelist/issues/236)).**
  A `cost` of `0`, a negative number or `NaN` used to make the walk loop
  forever; it now throws when that junction is reached. `Infinity` and
  non-number values throw too. An omitted `cost` still defaults to 1.
  **Upgrade step:** give every junction a finite `cost` above 0, or omit it.
  Detail under **Fixed**.

- **`score()` retries a failing persona-by-model cell
  ([#246](https://github.com/Kromatic-Innovation/panelist/issues/246)).**
  A failed adapter call used to be final. `score()` now makes up to 3 adapter
  calls for a failing cell by default (`deps.retries` defaults to `2`).
  Verdicts are unchanged, but call counts and spend can rise, and a
  non-idempotent adapter is called again. **Upgrade step:** size budgets for
  the extra calls, or pass `deps.retries: 0` to keep the old count. Detail
  under **Changed**.

- **A custom register `usage` string no longer replaces the honesty caveat
  ([#242](https://github.com/Kromatic-Innovation/panelist/issues/242)).**
  `registerPersonas({ usage })` used to make the custom string the whole
  stamped `honesty` value. The stamped value is now the custom string followed
  by the standard caveat, unless the string already contains the marker
  (`"not validation"`). **Upgrade step:** code that compares `honesty` to the
  exact custom string must expect the caveat after it. `getUsage()` still
  returns the raw string. Detail under **Changed**.

- **`providerOf` / `crossModel` can report a single-vendor panel as
  single-vendor
  ([#235](https://github.com/Kromatic-Innovation/panelist/issues/235)).**
  `providerOf` used to return the full id for an unrecognized model, so
  panels such as `[gpt-4o, o4-mini]` or `[mistral-large, mistral-small]`
  counted as several providers and reported `crossModel: true`. More vendors
  are now recognized, a `vendor/`-prefixed id maps to its prefix, and any
  other unknown id maps to `"unknown"`, so these panels now report
  `crossModel: false`. **Upgrade step:** a gate that requires `crossModel:
  true` can now stop such a panel; check your panels still span two vendors.
  Detail under **Fixed**.

### Added

- **The `isolation` envelope records adapter-reported tool use
  ([#278](https://github.com/Kromatic-Innovation/panelist/issues/278)).**
  An adapter's `complete()` may return `toolsUsed: string[]`, the tool ids it
  actually invoked. `spawn()`, `runPersona()`, `score()` and
  `runJunctionLoop()` now return `isolation: { tools, denied, used,
  unexpected }`. `used` is the sorted, de-duplicated union across the run's
  model calls, or `null` when any call did not report (so "not reported" no
  longer looks like "used nothing"). `unexpected` lists reported tools outside
  the allowlist. Reporting only: no verdict or stop reason changes. New
  helpers `normalizeReportedToolsUsed` and `createToolsUsedAccumulator`;
  `buildIsolationEnvelope` takes an optional third `used` argument. Callers
  that compare the whole envelope with an exact-shape check will see the two
  new keys.

- **`personasMissing`, `verdictReason` and the `requireEveryPersona` rubric
  setting
  ([#245](https://github.com/Kromatic-Innovation/panelist/issues/245)).**
  Quorum counts persona-by-model cells, so a whole persona could drop out and a
  verdict was still derived with nothing flagging it. Every `score()` result
  (live path and both fallback paths) now carries `personasMissing`, the ids of
  personas with zero successful calls, and `verdictReason`, one of `"score"`,
  `"below-quorum"`, `"total-outage"` or `"persona-missing"`. The new rubric
  setting `requireEveryPersona: true` forces the verdict to `"cut"` (reason
  `"persona-missing"`) when any persona is missing; it defaults to `false`, so
  default verdicts are unchanged. See `docs/invocation-contract.md`.

- **`complete`/`incompleteReason` on every `score()` result, and bounded
  retries of failed persona-by-model calls
  ([#246](https://github.com/Kromatic-Innovation/panelist/issues/246)).**
  A failed cell (transport error, adapter `ok: false`, unparsable reply) is now
  retried before the verdict is derived: `deps.retries` (default `2`, so up to 3
  attempts per cell) and `deps.retryDelayMs` (default `200`, doubled per retry).
  Every attempt goes through the concurrency limiter and no slot is held while
  waiting. Results carry `complete: boolean`, `incompleteReason`
  (`"total-outage"`, `"below-quorum"`, `"partial"` or `null`) and `attempts`
  (total adapter calls), so an outage-driven `cut` is distinguishable from a
  score-driven one. Verdict rules are unchanged. **Extra adapter calls:** a
  persistently failing cell now costs up to 3 calls by default; pass
  `retries: 0` to keep the old call count. See `docs/invocation-contract.md`.
- **`failureSample` on every result
  ([#249](https://github.com/Kromatic-Innovation/panelist/issues/249)).**
  An adapter's failure reasons (the thrown message or `res.reason`) were
  discarded and only counts survived. Every `score()` result, including both
  fallback paths, now carries up to 5 `{ persona, model, cause, reason }`
  entries in task order, reflecting each failed cell's final attempt. Reasons
  are truncated to 200 characters, never include reply text, and have any
  echoed prompt or artifact text replaced with `[redacted]`.
  `failuresByCause` counts are unchanged. The limits (5 entries, 200
  characters) are internal constants in `src/lib/score.mjs`, not exports of
  the package entry. See `docs/invocation-contract.md`.

- **Registered personas are now frozen copies, and a junction may not be named
  `"bail"` ([#251](https://github.com/Kromatic-Innovation/panelist/issues/251)).**
  Code that mutates a persona returned by `getPersona`/`getPersonas` now throws
  in strict mode (ESM) instead of silently editing the registry; build a new
  record and `registerPersonas` it instead. A junction graph with a junction
  keyed `"bail"` now throws from `runJunctionLoop`; rename that junction.

- **`fenceArtifact` and `quorumRequired` are now exported from the package
  entry ([#251](https://github.com/Kromatic-Innovation/panelist/issues/251)).**
  Both were documented as public but only reachable through `src/lib/score.mjs`,
  which the `exports` map blocks. `import { fenceArtifact, quorumRequired }
  from "panelist"` now works.
- **TypeScript declarations now ship ([#251](https://github.com/Kromatic-Innovation/panelist/issues/251)).**
  A hand-written `src/index.d.ts` declares every runtime export of the package
  entry and is wired through `types` in `package.json` (top level and the `"."`
  exports condition). Large or open-ended shapes use loose types
  (`unknown`/records) rather than guess. The `panelist/packs/*` subpaths stay
  untyped. A test keeps the declared names in lockstep with the runtime
  exports.

### Fixed

- **Blank or whitespace-only axis scores are now missing, not `0`
  ([#247](https://github.com/Kromatic-Innovation/panelist/issues/247)).**
  `"trust": ""` was converted by `Number("")` to `0`, so an all-blank reply
  counted as a reporting panelist toward quorum. Blank strings now parse as
  missing, and a reply with no parseable axis is an `unparsable` failure.

- **`spawn` no longer hides parse failures
  ([#248](https://github.com/Kromatic-Innovation/panelist/issues/248)).**
  A truncated or non-JSON reply used to return `dealKillers: []`, which read as
  "no objections". Every spawn envelope now carries `parseOk: boolean` and
  `failuresByCause` (the same `{ transport, unparsable }` shape `score()` uses;
  `unparsable: 1` on a parse failure). On a parse failure `dealKillers` is
  `null` (shape change: consumers must handle `null`) and `message` stays the
  raw trimmed reply text. Transport failures still throw.

- **Object-form rubric axis descriptions now reach the model prompt
  ([#234](https://github.com/Kromatic-Innovation/panelist/issues/234)).**
  `axes: { clarity: "..." }` descriptions were dropped because the rubric was
  normalized twice and the second pass, seeing an array of axes, reset
  `axisDescriptions` to null. `normalizeRubric` is now idempotent and keeps
  the descriptions, matching `docs/invocation-contract.md`.
- **`providerOf` no longer treats each unrecognized model as its own provider
  ([#235](https://github.com/Kromatic-Innovation/panelist/issues/235)).**
  Unrecognized ids used to fall back to the full id, so single-vendor panels
  such as `[gpt-4o, o4-mini]` or `[mistral-large, mistral-small]` reported
  `crossModel: true`. The vendor table now also covers the o-series
  (anchored), `gemma`, `llama`, `mistral`/`mixtral` and `grok`; an unknown id
  with a `vendor/` prefix maps to that prefix, and any other maps to
  `"unknown"`. `crossModel` may now be `false` for panels that previously
  reported `true`.
- **The junction engine never terminated when a junction's `cost` was 0,
  negative or NaN
  ([#236](https://github.com/Kromatic-Innovation/panelist/issues/236)).**
  `runJunctionLoop` now accepts only a finite `cost > 0` (omitted still
  defaults to 1); anything else, including `Infinity`, throws when that
  junction is reached, before a turn is spent. A new hard turn cap,
  `opts.maxTurns` (default 1000), ends a walk with the
  new `stopReason: "max-turns"`. Documented in `docs/junction-contract.md`.
- **`drift-check.mjs` auto-ran its CLI and called `process.exit()` inside any
  consumer script that happened to be named `drift-check.mjs`
  ([#237](https://github.com/Kromatic-Innovation/panelist/issues/237)).**
  The CLI now runs only when `src/lib/drift-check.mjs` is itself the process
  entry module (realpath-compared against `process.argv[1]`, which may be
  absent), so `import { checkRecords } from "panelist"` from a consumer's
  `scripts/drift-check.mjs` no longer prints panelist's report or exits early.
  `npm run drift` is unchanged and still exits non-zero on drift. The
  entry-module check (`isEntryModule`) is internal to `drift-check.mjs`, not
  exported from the package entry; `main()` now accepts optional injected
  packs.

- **`calibratePersonas` no longer reports confident correlations from missing
  or non-numeric data
  ([#238](https://github.com/Kromatic-Innovation/panelist/issues/238)).**
  `null` was ranked as `0` and `NaN` broke the rank sort, so `[1, null, 3, 4]`
  gave Spearman 0.8 and `[1, NaN, 3, 4]` gave 1.0. Pairs where either side is
  not a finite number (`null`, `undefined`, `NaN`, `Infinity`, numeric strings)
  are now skipped, and each leaderboard row's `n` is the count of pairs
  actually used. Scores and `realSignal` may now be keyed by id (`{ id, value }`
  entries or an `{ [id]: value }` object) and are then joined by id instead of
  position; an id missing on either side drops that pair. A positional length
  mismatch now reports `n: 0` alongside the `null` correlation. Default keep
  and good thresholds are the medians of the usable pairs.

### Changed

- **`score()` now makes up to 3 adapter calls per failing cell by default
  ([#246](https://github.com/Kromatic-Innovation/panelist/issues/246)).**
  Previously a failed call was final. Callers that meter or budget adapter
  calls, or whose adapters are not idempotent, should size for the extra calls
  or pass `retries: 0`. `failuresByCause` and `panelistsFailed` still count
  final failures once per cell, not once per attempt.

- **`registerPersonas` stores a deep-frozen copy of each record, and is atomic
  ([#251](https://github.com/Kromatic-Innovation/panelist/issues/251)).**
  The registry used to keep the caller's own object, so editing it after
  registration changed the registered persona. Each record is now
  `structuredClone`d and deep-frozen at registration. Registration also
  validates every source before committing anything: an invalid record
  partway through a call no longer leaves the earlier records, rubrics or
  `usage` registered.
- **`runJunctionLoop` rejects a junction id of `"bail"`
  ([#251](https://github.com/Kromatic-Innovation/panelist/issues/251)).**
  The id is reserved for the engine's always-available bail decision; the
  graph now fails fast with a clear error. Only the key is checked, so no
  junction content is read.
- **`.github/workflows` use one `actions/setup-node` pin
  ([#251](https://github.com/Kromatic-Innovation/panelist/issues/251)).**
  `release.yml` moved `actions/setup-node` from v7.0.0 (`8207627`) to v7.1.0
  (`949feb2`), the pin the other workflows already used, so every workflow
  now runs the same setup-node release.

- **A custom register `usage` string no longer replaces the standard honesty
  caveat; it is now appended to
  ([#242](https://github.com/Kromatic-Innovation/panelist/issues/242)).**
  With `registerPersonas({ usage: "Internal panel output." })`, the stamped
  `honesty` value is the custom text first, then the standard caveat, so
  `assertHonestyStamped` is `ok: true` and `formatPanelSummary` carries the
  marker. A custom string that already contains the marker (`"not
  validation"`) is used as-is, not double-stamped. The composition is done by
  `composeUsage`, an internal helper in `honesty.mjs` that the package entry
  does not export. `getUsage()` still returns the raw registered string.

### Security

- **Prompt fence hardening for edge quotes.** `fenceArtifact()` now separates a
  leading or trailing `"` in the fenced text from the `"""` fence with a
  zero-width space, so quotes at the edges of an artifact can no longer merge
  with the fence and shift its boundary. The fence-injection tests now count
  overlapping `"""` and cover leading/trailing `"`, `""` and longer runs.

- **Prototype-pollution hardening for junction ids.**
  `aggregateJunctionTraces()` now accumulates drop-off and per-junction counts
  in `Map`s and emits plain objects, so ids such as `__proto__` or
  `constructor` can no longer write to `Object.prototype`. `runJunctionLoop()`
  also rejects a graph that names a junction `__proto__`, `constructor` or
  `prototype`. A test asserts `Object.prototype` is untouched.

### Docs

- **Tool-isolation threat-model note.** `docs/invocation-contract.md` (Tool
  isolation) and `SECURITY.md` now state that enforcing the tool allowlist is
  the adapter's responsibility, that panelist cannot detect an adapter that
  ignores it, and what the `isolation` envelope can and cannot show (it records
  what was granted and any reported denials, not what the adapter actually did).

- **Tool-isolation wording corrected, and a 0.4.2 semver note
  ([#243](https://github.com/Kromatic-Innovation/panelist/issues/243)).**
  The README and `docs/invocation-contract.md` no longer claim isolation is
  "by construction": panelist resolves a deny-by-default allowlist, forwards
  it to the adapter, and reports it (`isolation.tools`, `isolation.denied`),
  and the adapter is responsible for enforcing it. The `0.4.2` entry now
  notes that its verdict change should have been a minor release, and the 0.x
  scheme description above no longer mislabels patch releases as `0.0.x`.

- **Breaking-change protocol for releases
  ([#233](https://github.com/Kromatic-Innovation/panelist/issues/233)).**
  `CONTRIBUTING.md`'s release steps now require a `### Breaking` section in
  any changelog entry that breaks callers, and add a step 7: after the npm
  publish, file one consumer-update issue in each consumer repo (version,
  breaking change, interface to update) and link the issues from the GitHub
  Release. The consumer list is not kept in this public repo. Instead the
  step documents an org code-search discovery method that covers nested
  `package.json` manifests, lockfile-only transitive dependents, and
  consumers that get panelist through another Kromatic package installed by
  git tag. `AGENTS.md` points to the step.

## [0.4.2] - 2026-11-21

**This patch pins another verdict channel closed.** On a *total* panel outage
(zero panelists reported at all), `verdict` is now library-pinned to `"cut"`
even when the run supplies a custom `deps.fallback` — that callback's own
`verdict` (a passing `"keep"`, an off-vocabulary value, or an omitted field)
is overwritten. This affects only callers who pass `deps.fallback` to `score`
/ `scoreCandidate` / `rankCandidatesWith`; the built-in fallback already
returned `"cut"` and is unaffected, and panels that report at least one
panelist are unaffected. The change is fail-closed by design, the same
posture `0.4.0` gave the built-in fallback and `0.4.1` gave partial quorum
attrition — see **Fixed**.

**Semver note.** The total-outage verdict change
([#176](https://github.com/Kromatic-Innovation/panelist/issues/176)) was
behaviour-changing for callers with a custom `deps.fallback`. Under the 0.x
policy above it should have shipped as a minor release (`0.5.0`), not a patch.
The `0.4.2` tag is left as published.

### Fixed

- **A custom `deps.fallback` could return a passing verdict on a completely
  dead panel, or omit/garble `verdict` so the candidate vanished from both
  `rankCandidatesWith`'s `shortlist` and `cut`
  ([#176](https://github.com/Kromatic-Innovation/panelist/issues/176)).** On
  the `byPersona.length === 0` branch of `scoreCandidate`, `verdict` is now
  pinned to `FALLBACK_VERDICT` (`"cut"`) unconditionally, regardless of what a
  custom `deps.fallback` returned. Every other field the fallback emitted —
  `scores`, `aggregate`, `note`, `fallback`, and arbitrary caller-added keys —
  still passes through untouched. The same path also closes a crash: a custom
  fallback that omits `aggregate` (or emits a non-finite `aggregate.overall`)
  previously threw inside `rankCandidatesWith`'s sort; a missing/non-finite
  `aggregate.overall` on this path now defaults to `0` so the sort stays
  total.

### Docs

- **Rubric reference for `score()`
  ([#174](https://github.com/Kromatic-Innovation/panelist/issues/174)).**
  `docs/invocation-contract.md` now documents every caller-settable field on the
  `rubric` object — `axes`, `killAxes`, `killFloor`, `cut_threshold`, `quorum` —
  with each field's default read from `normalizeRubric`, the two accepted shapes
  of `axes` (and why `axisDescriptions` is not a field you set), and the
  fall-back-never-throws normalization rule, including that `killFloor` and
  `cut_threshold` are finite-checked but **not** range-checked while `quorum` is.
  `cut_threshold` previously appeared nowhere in `docs/` at all.
- **`README.md` signposts the canonical package
  ([#175](https://github.com/Kromatic-Innovation/panelist/issues/175)).** The
  install section now states that the unscoped `panelist` on npmjs.org is the
  canonical package, and that any `@kromatic-innovation/panelist` on GitHub
  Packages is a retired publish path that receives no further releases — so a
  consumer who finds the scoped listing first is pointed at the current package
  instead of a stale one.

## [0.4.1] - 2026-09-02

**This patch moves an observable verdict.** A panel that runs but comes back
below quorum now returns `verdict: "cut"` where it previously derived a verdict
from whichever panelists survived — and a lone survivor returning neutral
scores derived `"keep"` (see **Changed**). Panels that meet quorum are
unaffected.

### Highlights

- **A partly-failed panel no longer returns a passing verdict.** `0.4.0` closed
  this for a *totally* dead panel, but one panelist short of that the verdict
  was still derived from the survivors — so a 19-of-20 provider outage could
  still hand a programmatic gate a `"keep"`. Scoring now fails closed unless a
  strict majority of the attempted panel reports.
- **New `rubric.quorum` (default `0.5`) tunes or disables that floor,** and a
  new `quorum` envelope on every result reports how much of the panel actually
  came back and whether the verdict was derived or pinned.
- **If you gate on `verdict`, re-check your degraded-panel path before
  upgrading.** This is the only behavior change in the release; healthy panels
  score exactly as they did in `0.4.0`.
- **Governance and provenance documentation caught up with reality:** an
  accountable maintainer and the project's actual run-model are stated in
  `CONTRIBUTING.md`, the release pipeline is named in-scope security surface,
  and GitHub Releases now exist for every published version.

### Added

- **`CONTRIBUTING.md` names an accountable maintainer, and says plainly how
  this project is actually run
  ([#161](https://github.com/Kromatic-Innovation/panelist/issues/161)).** A new
  "Who maintains panelist" section names Kromatic (the `Kromatic-Innovation`
  GitHub organization) as the accountable party and collects the contact paths
  that already existed — `security@kromatic.com` for vulnerabilities, the issue
  tracker for everything else. It also states what a prospective dependant
  needs in order to judge the project for themselves: most commits here are
  authored by automation running under Kromatic's direction, there is no
  dedicated review team, and **no response-time commitment is offered on pull
  requests or feature requests** (the response times in `SECURITY.md` cover
  security reports only). Accountability sits with the organization rather than
  a single named individual by design — an organizational mailbox and
  org-owner admin do not depend on one person staying reachable — and if
  Kromatic ever stops maintaining panelist, Apache-2.0 plus fully public
  history means forking is available without asking. No new contact address and
  no named individual were added.

- **The new-issue chooser now surfaces the private security-reporting path
  ([#164](https://github.com/Kromatic-Innovation/panelist/issues/164)).**
  `.github/ISSUE_TEMPLATE/config.yml` gained a `contact_links` entry pointing
  at the repository's security policy, so someone about to file a vulnerability
  as a public issue sees the private route before they do, rather than only
  finding it if they open `SECURITY.md` first. Blank issues remain enabled.

### Changed

- **A panel below quorum no longer derives its verdict from the survivors
  ([#167](https://github.com/Kromatic-Innovation/panelist/issues/167)).**
  [#80](https://github.com/Kromatic-Innovation/panelist/issues/80), shipped in
  `0.4.0`, pinned the verdict to `"cut"` when *every* panelist failed — but it
  pinned the endpoint and left the slope. One panelist short of a total outage,
  the verdict was still *derived* from whoever came back, and a lone survivor
  returning a neutral `5` on every axis aggregates to `overall: 5.0` against the
  default `cut_threshold` of `5.0`, which `decideVerdict`'s strict
  `overall < cut_threshold` reads as `"keep"`. A 19-of-20 provider outage
  therefore returned a **passing** verdict to a programmatic gate: the exact
  consumer hazard [#80](https://github.com/Kromatic-Innovation/panelist/issues/80)
  was meant to close, surviving in the partial-attrition case.

  `scoreCandidate` now trusts a derived verdict only when a quorum of the
  attempted panel reported. The new `rubric.quorum` is a fraction, default
  `0.5`, applied as a **strict** majority —
  `required = min(panelSize, floor(panelSize × quorum) + 1)`. That closes
  `panelistsFailed === panelSize - 1` uniformly for every `panelSize >= 2`,
  while a deliberately-configured solo panel (`panelSize` 1) still derives its
  verdict as before: quorum is about *unexpected attrition*, not panel size.
  Below quorum the verdict is pinned to `"cut"`. The survivors' per-persona
  scores and the aggregate are still reported in full for human context —
  nothing is hidden, only the machine-readable verdict fails closed.

  **This changes an observable verdict on the attrition path.** A candidate
  whose panel came back below quorum and previously scored `"keep"` now scores
  `"cut"`; because `rankCandidatesWith` splits its result on exactly that
  field, such a candidate now lands in `cut` rather than `shortlist`. If you
  gate on `verdict`, re-check your degraded-panel path before upgrading.
  **Panels that meet quorum are entirely unaffected,** and `decideVerdict`'s own
  semantics are untouched — no healthy-panel verdict moves.

  Both built-in result paths (the live panel and the neutral fallback) now
  carry a `quorum` envelope —
  `{ required, reported, panelSize, fraction, met }`, plus a
  "REQUIRES HUMAN REVIEW" `note` when `met` is `false` — so a caller can tell a
  pinned verdict from a derived one without re-deriving the arithmetic. A
  custom `deps.fallback` replaces the built-in fallback wholesale and is under
  no obligation to emit the envelope, so guard when reading `quorum` off an
  arbitrary result. `quorum: 0` opts out of the floor entirely but **cannot**
  reopen [#80](https://github.com/Kromatic-Innovation/panelist/issues/80): the
  total-failure branch pins its verdict before the quorum check runs.
  `quorum: 1` demands the whole panel.

- **`SECURITY.md` declares the release pipeline in-scope supply-chain surface
  ([#162](https://github.com/Kromatic-Innovation/panelist/issues/162)).** The
  policy previously scoped itself to the library's own code, noting only that
  zero runtime dependencies narrow the attack surface. It now says explicitly
  that the way `panelist` reaches npm is itself reportable:
  `.github/workflows/release.yml` publishes the unscoped `panelist` package to
  the public registry on a pushed `v*` tag, authenticating via npm Trusted
  Publishing (OIDC), with **no long-lived npm token** stored in this repository
  or its organization; before publishing, it asserts that the tag name matches
  `package.json`'s `version` and that the tagged commit is an ancestor of
  `origin/main`, so a tag on unmerged code is rejected rather than released.
  Any way to publish a `panelist` release without those assertions holding, or
  to obtain the publishing identity, is a security issue under the same private
  process. Each claim was verified against the workflow. This documents the
  existing pipeline — nothing about the pipeline itself changed.

### Docs

- **GitHub Releases backfilled for every published version, and cutting one is
  now step 6 of the release flow — including what going back to do it cost
  ([#163](https://github.com/Kromatic-Innovation/panelist/issues/163)).**
  panelist had published annotated tags but no GitHub Releases, so the public
  GitHub record did not line up with npm's version history for anyone checking
  provenance. Releases now exist for `v0.2.0`, `v0.2.1`, `v0.3.0` and `v0.4.0`,
  with notes reproduced from each version's own `CHANGELOG.md` section and
  `v0.4.0` marked latest. **No tag was created, moved, or re-pointed** —
  `--verify-tag` is documented so the command fails rather than inventing one.
  `CONTRIBUTING.md` gains the step, carefully scoped: in the current flow the
  Release is a release-notes and public-record step performed *after*
  `release.yml` has published, and is **not** a publish trigger — the pushed
  tag is what publishes.

  **What the backfill set off, plainly.** The safety check run beforehand
  grepped the *working tree* for a `release:` workflow trigger and found none.
  That check was the wrong one. GitHub resolves a `release`-triggered workflow
  from the **release's own tag ref**, not from the default branch, so deleting
  such a workflow on `develop` does not disarm it for tags that predate the
  deletion. `publish.yml` — removed on `develop` in
  [#123](https://github.com/Kromatic-Innovation/panelist/issues/123) — is still
  present in the trees at `v0.2.0`, `v0.2.1` and `v0.3.0`. Cutting those three
  Releases ran it and republished `@kromatic-innovation/panelist` 0.2.0, 0.2.1
  and 0.3.0 to GitHub Packages: the very publish path
  [#123](https://github.com/Kromatic-Innovation/panelist/issues/123) had
  retired. `v0.4.0`'s tree contains no `publish.yml` and fired nothing.
  **The public npm package (unscoped `panelist`) is unaffected** — nothing was
  published to, unpublished from, or otherwise altered on the public registry.

  **Operator decision, 2026-09-02: those three GitHub Packages versions are
  being left in place, not deleted.** They were built from the tags they are
  named for, and
  [#123](https://github.com/Kromatic-Innovation/panelist/issues/123)'s
  retirement was always about stopping *future* publishes rather than
  withdrawing what had already been published there — as the `[0.4.0]` entry
  for that issue states. This is a settled decision, not an open loose end.

  The correct precondition is a **per-tag** check rather than a working-tree
  grep — `gh api /repos/Kromatic-Innovation/panelist/contents/.github/workflows?ref=vX.Y.Z`
  before backfilling a Release for any older tag. That check is now written
  into `CONTRIBUTING.md`'s step 6, and the "not a publish trigger" paragraph is
  scoped to the current flow instead of standing as a general claim that a
  Release can never run anything.

- **`docs/architecture.md` was added during the `0.4.0` window without a
  changelog bullet; recording it here
  ([#97](https://github.com/Kromatic-Innovation/panelist/issues/97), commit
  `52b82d1`, gap found in
  [#165](https://github.com/Kromatic-Innovation/panelist/issues/165)).** It is
  a durable architecture map — the three invocation planes, module boundaries,
  the dependency graph, and the design invariants that explain why the code
  looks the way it does. It deliberately carries no line numbers, metrics, or
  findings, so it needs updating only when a module is added, removed or
  re-layered, or when one of its invariants stops being true. The published
  `[0.4.0]` section is tagged and immutable, so the missing bullet is recorded
  in this entry rather than retrofitted there.

- **CHANGELOG entries now open with a Highlights list
  ([#166](https://github.com/Kromatic-Innovation/panelist/issues/166)).** A
  release-candidate review panel scored `[0.4.0]` as hard to take the shape of
  without reading all twelve issues' worth of bullets. Going forward each
  version entry opens with 3-5 Highlights written for someone deciding whether
  to upgrade, before the detailed subsections; the convention is documented in
  `CONTRIBUTING.md`'s release steps. This entry is the first to follow it. The
  published `[0.4.0]` entry is not retrofitted.

- **`docs/` caught up with the quorum floor
  ([#172](https://github.com/Kromatic-Innovation/panelist/issues/172)).**
  `docs/invocation-contract.md` documented `score()`'s return as five keys and
  its rubric input as four; both lists read as exhaustive and both were stale —
  the return omitted `quorum` along with `candidate`, `panelSize`,
  `panelistsReported`, `failuresByCause`, `honesty` and `isolation`, and the
  rubric omitted `quorum`. Both now match `src/lib/score.mjs`, with the
  attrition envelope, the conditional `note`, and the fallback path's extra
  `fallback: true` spelled out. `docs/architecture.md`'s fail-behavior table
  asserted the inverse of shipped behavior — "one dead panelist shouldn't kill
  the run" is false at `panelSize` 2, where one dead panelist is below quorum
  and the verdict pins to `"cut"` — and used "quorum" in a sense contradicting
  `rubric.quorum`; the rationale is corrected and the neighbouring `spawn` /
  `junction` row's colliding use of the same word is swapped for "panel". No
  code changed: the code was right and the docs described it wrongly.

## [0.4.0] - 2026-09-01

**Minor under pre-1.0 semantics** — a total panel failure now returns
`verdict: "cut"` where it previously returned `"keep"` (see **Changed**).

### Added

- **Persona records may carry an optional register-carried `modelTier`
  ([#119](https://github.com/Kromatic-Innovation/panelist/issues/119), companion to cwc#1879).** A persona can now declare a default
  model tier once (e.g. `modelTier: "sonnet"`) instead of requiring `model` at
  every `spawn`/`runPersona` call site. Resolved in `src/lib/spawn.mjs`,
  most-specific-wins: an explicit per-call `task.model`/`opts.model`
  (panelist#113) always overrides `persona.modelTier`; with neither set, the
  `model` key is left off the `complete()` call entirely, same as today. Like
  `model`/`tools`, `modelTier` is purely execution-shaping — it is not in
  `PERSONA_FIELDS` and never affects the rendered prompt
  (`renderRunnerPrompt`/`buildSpawnPrompt` output is byte-identical with or
  without it), and it is not validated against any model catalog. A
  `registerPersonas` object source (`{ personas, rubrics?, usage?,
  modelTier? }`) may also set a source-level default `modelTier` applied to
  every record from that source that doesn't set its own; a per-record
  `modelTier` always wins. Additive and optional throughout — omitting
  `modelTier` leaves today's behavior byte-identical; `SCHEMA_VERSION` stays
  at `2`. See `docs/invocation-contract.md`'s "Model tier resolution" section.

- **New manual eval: tool-use prompt-injection regression against real models
  ([#96](https://github.com/Kromatic-Innovation/panelist/issues/96)).** `eval/tool-injection.mjs` is a small, manually-triggered (never
  CI, never a required check) security regression test — four adversarial
  cases, not an eval suite, not fuzzing — that confirms the tool-isolation
  gate (`src/lib/isolation.mjs`) holds when a real model (one Anthropic, one
  OpenAI) is induced, via injected artifact text, into unauthorized tool
  use. Every assertion reads the gate's own `isolation.tools`/
  `isolation.denied` envelope, never model wording or verdict quality. Case
  2 confirms a granted tool stays usable after an ungranted attempt is
  denied (no false-positive lockout); Case 3 confirms the `DISCOVERY_TOOLS`
  closed-under-discovery invariant against a live model; Case 4 exercises
  the `"""`-fence neutralization from [#82](https://github.com/Kromatic-Innovation/panelist/issues/82) but is explicitly documented as
  weak evidence that does **not** close [#82](https://github.com/Kromatic-Innovation/panelist/issues/82) (a separate, ungated
  verdict/axis-score-injection surface). Factored the raw-`fetch` provider
  adapter plumbing out of `eval/contract-conformance.mjs` into a new shared
  `eval/_adapters.mjs` (re-pointed [#95](https://github.com/Kromatic-Innovation/panelist/issues/95)'s import; [#95](https://github.com/Kromatic-Innovation/panelist/issues/95)'s own behavior is
  unchanged) and added `toolCapableAnthropicClient`/
  `toolCapableOpenaiClient`, which expose a fixed probe tool set
  (`recall`/`web_fetch`/`tool_search`) at the provider API level and report
  every attempted-but-ungranted call via `deniedToolCalls`. With no
  credentials, `node eval/tool-injection.mjs` (or `--self-test`) runs the
  same four cases' assertion logic against panelist's own mock
  tool-attempting client (`test/_helpers.mjs`), proving the gate-assertion
  code path offline. Zero added dependency. Triggered via
  `.github/workflows/eval-tool-injection.yml` (`workflow_dispatch` only;
  same 1Password credentials as [#95](https://github.com/Kromatic-Innovation/panelist/issues/95), tracked by [#108](https://github.com/Kromatic-Innovation/panelist/issues/108)). See the new "Eval:
  tool-injection" README section and `eval/README.md`.

- **New manual eval: contract conformance across supported models ([#95](https://github.com/Kromatic-Innovation/panelist/issues/95)).**
  `eval/contract-conformance.mjs` is a manually-triggered (never CI, never a
  required check) harness that checks whether panelist's DEFAULT prompts
  (`buildEvalPrompt`, `buildSpawnPrompt`, the junction loop's `CONTRACT`)
  reliably produce output panelist's OWN parsers (`extractScore`,
  `extractJsonObject`) can consume, across all 6 models panelist claims to
  support (3 Anthropic, 3 OpenAI) and all 4 execution planes (scoring,
  single-turn comment, single-turn vote+schema, multi-turn junction). It also
  asserts `providerOf()` buckets every model id correctly (the guard behind
  the `crossModel` guarantee) with no API call required. Parseability only —
  not verdict/persona quality. Zero added dependency: provider calls use
  Node 20's built-in `fetch` directly, no SDK. Lives under `eval/`, not
  `test/` or `package.json`'s `files`, so it never runs via `npm test` and is
  never published. Triggered via `.github/workflows/eval-contract-conformance.yml`
  (`workflow_dispatch` only). See the new "Eval: contract conformance"
  README section and `eval/README.md`.

- **`maxTokens`/`temperature` are now injectable, and scoring/spawn/junction
  failures are diagnosable ([#85](https://github.com/Kromatic-Innovation/panelist/issues/85)).** The three model-call sites
  (`score.mjs`'s `scoreCandidate`, `spawn.mjs`'s `spawn`, `junction.mjs`'s
  `runJunctionLoop`) previously hardcoded `maxTokens`/`temperature`,
  divergently (512 vs. 1024) and non-overridably. All three now read
  `deps.maxTokens ?? <named default>` / `deps.temperature ?? <named
  default>` (nullish coalescing, so an explicit `0` is honored), defaulting
  to today's values — `SCORE_MAX_TOKENS = 512` on the scoring plane,
  `DEFAULT_MAX_TOKENS = 1024` on spawn/junction, `DEFAULT_TEMPERATURE = 0`
  everywhere. The 512-vs-1024 divergence is preserved and documented
  in-line, not silently unified — whether the two planes should converge is
  a separate product decision this issue explicitly defers.
  Additionally, `scoreCandidate`'s result (both the live-panel path and the
  `neutralFallback` path) now carries `panelSize` (total persona x panelist
  tasks attempted), `panelistsReported` (how many produced a usable score),
  and `failuresByCause: { transport, unparsable }` — a breakdown of the
  existing `panelistsFailed` total that distinguishes a transport-level
  failure from a reply that came back but didn't parse (the bucket a
  `maxTokens`-truncated reply lands in). `panelistsFailed` itself is
  unchanged for back-compat; all new fields are additive.

### Changed

- **GitHub Packages publishing retired in favor of public npm
  ([#123](https://github.com/Kromatic-Innovation/panelist/issues/123)).**
  `.github/workflows/publish.yml`, which published a second, org-scoped copy of
  every release to GitHub Packages as `@kromatic-innovation/panelist` on
  `release: published`, has been deleted. panelist now has exactly one publish
  path: the unscoped `panelist` package on the public npm registry, published by
  `.github/workflows/release.yml` on a pushed `v*` tag via OIDC Trusted
  Publishing. Consumers already installed from public npm, so no install
  instructions change. `package.json`'s `publishConfig.registry` pin to
  `npm.pkg.github.com` — which existed solely for the retired workflow, and
  which `release.yml` stripped in-CI before every public publish — has been
  removed with it. Nothing already published to GitHub Packages was unpublished;
  this only stops future publishes. Also closes the Scorecard
  `TokenPermissionsID` alert for the deleted workflow's top-level
  `packages: write` scope.

- **De-duplicated `normalizeReportedDenial` across the three execution
  planes ([#90](https://github.com/Kromatic-Innovation/panelist/issues/90)).** `score.mjs`, `spawn.mjs`, and `junction.mjs` each defined
  an identical private `normalizeReportedDenial(entry, reviewer)` helper
  that normalizes a client-reported denial (a bare tool-id string, or a
  `{ tool, at }` object) into the locked `isolation.denied[]` shape via
  `recordDenial`. It now has one implementation, exported from
  `src/lib/isolation.mjs` alongside `recordDenial`/`createToolGate`/
  `buildIsolationEnvelope`; all three planes import it instead of defining
  their own copy. Reviewer attribution is unchanged and still differs per
  plane at the call site (`persona.id` in score, `personaId` in spawn,
  `reviewerFor(persona)` in junction). Pure structural move — no behavior
  change.

- **Broke the `junction.mjs` <-> `junction-schema.mjs` import cycle ([#89](https://github.com/Kromatic-Innovation/panelist/issues/89)).**
  The two modules imported from each other (`junction.mjs` imported
  `buildTrace`/`normalizeEngagement` from `junction-schema.mjs`, which
  imported `BAIL` back from `junction.mjs`). It was harmless today only by
  accident of where the reference sat, and a future module-scope use of
  either binding would have turned it into a TDZ `ReferenceError` with a
  misleading stack trace. `BAIL`'s definition now lives in a new leaf
  module, `src/lib/junction-constants.mjs`, which imports from neither
  file; `junction.mjs` re-exports `BAIL` from there so `import { BAIL }
  from "panelist"` (`src/index.mjs`) is unaffected. Pure structural move —
  no behavior change.

- **A total panel failure no longer returns a passing verdict ([#80](https://github.com/Kromatic-Innovation/panelist/issues/80)).** When
  every panelist failed, `scoreCandidate` fell back to a neutral 5 on every
  axis and *derived* the verdict — but the neutral 5 collides with the default
  `cut_threshold` of 5.0, and `decideVerdict` cuts only on
  `overall < cut_threshold`, so a total provider outage returned
  `verdict: "keep"`. A programmatic gate (`if (result.verdict === "keep")
  publish()`) therefore published everything during an outage. The
  neutral-fallback verdict is now pinned to `"cut"` (fail-closed) rather than
  derived; the neutral scores and the "REQUIRES HUMAN REVIEW" note are still
  reported for human context. The magic `5` is now the named constant
  `NEUTRAL_FALLBACK_SCORE`, defined next to `DEFAULT_CUT_THRESHOLD` so the
  collision is visible at the point of definition.

### Docs

- **`isolation.tools` documented as the effective set, not a union across
  differentiated reviewers ([#139](https://github.com/Kromatic-Innovation/panelist/issues/139), companion to
  [zenodotus#82](https://github.com/Kromatic-Innovation/zenodotus/issues/82)).**
  `unionTools`' docstring, the "Assembling a panel" bullet in
  `docs/invocation-contract.md`, and the `src/index.mjs` export comment
  previously described the panel-level `isolation.tools` as a union across
  per-persona tool sets. That framing implied a per-reviewer allowlist
  configuration surface that does not exist in either implementation:
  `createToolGate` derives the allowlist from `opts.tools` alone, and the
  `reviewer` it also takes is used only to attribute denials. Per
  PANEL_VERDICT_SPEC **1.2**, the top-level value is now described as the
  *effective set* applied uniformly across reviewers. Accumulating across
  calls is unchanged and still correct — a provider may grant a different set
  per call, and the accumulated value is the effective set the verdict was
  produced under. Wording only; `unionTools`' implementation is untouched and
  no observable behavior changes. Adds a lock-in test mirroring zenodotus's
  ("two reviewers under one config resolve to identical allowlists") so the
  two independent implementations cannot drift on what the field means.

- **README and best-practices doc reconciled with actual cross-model and
  kill-floor behavior ([#87](https://github.com/Kromatic-Innovation/panelist/issues/87)).** README's "Cross-model panels" bullet and
  intro line read as if panelist enforced a ≥2-provider panel by default;
  in fact panelist bundles no provider layer, cannot compose the panel for
  the caller, and a single-provider panel runs to completion and returns
  `crossModel: false` — the flag is reported, not enforced. Both spots now
  say so explicitly. Separately, `docs/synthetic-persona-best-practices.md`'s
  "Kill-floors" bullet described a panel-level kill-rate signal that no code
  computes; it's now annotated `(not yet implemented in panelist)` and
  distinguished from the unrelated, already-implemented per-axis
  `killAxes`/`killFloor` verdict rule in `score.mjs`. No behavior changed.

### Security

- **OSS "go-public" workflow gates revisited against live platform behavior
  ([#84](https://github.com/Kromatic-Innovation/panelist/issues/84)).** Both `dependency-review.yml` and `scorecard.yml` carried in-file
  instructions to flip a setting "at the OSS go-public gate"; the repo is
  public and published (`0.3.0` on npm) but the flips were never made. Both
  were attempted and **observed** (2026-07-30), since third-party platform
  behavior must be checked, not recalled:
  - `scorecard.yml` — **flipped.** `publish_results: true` (publishing the
    OpenSSF rating is the point of running Scorecard on a public project) and
    `continue-on-error` dropped on all three steps, so a broken run is visible
    rather than silently green. Scorecard runs only on the default branch, so
    this is verified by the push-to-`develop` run after merge (it does not run
    on PRs by design).
  - `dependency-review.yml` — **could not be flipped; kept advisory with an
    accurate reason.** Dropping `continue-on-error` was observed to hard-fail
    with *"Dependency review is not supported on this repository. Please ensure
    that Dependency graph is enabled"* — the Dependency graph feature is not
    enabled for this repo, and enabling it requires repo/org **admin**
    (unavailable to the automation). `continue-on-error` is retained so it
    doesn't paint every PR red; a follow-up issue tracks the admin action to
    enable Dependency graph, after which the flip completes.
  - The stale "ADVISORY until go-public" comments in both files were replaced
    with comments describing the *actual* current state, so they no longer
    mislead the next reader into thinking the repo is private.

- **An untrusted artifact could break out of its `"""` fence and inject
  content into the prompt ([#82](https://github.com/Kromatic-Innovation/panelist/issues/82)).** All three prompt builders
  (`buildEvalPrompt` in `score.mjs`, `buildSpawnPrompt` in `spawn.mjs`, and
  the current-junction view in `junction.mjs`) fenced untrusted artifact/
  content text with a raw, unescaped `` `"""${text}"""` `` interpolation.
  An artifact whose own text contained `"""` could close that fence early,
  and whatever followed would flow past the intended containment as if it
  were prompt scaffold rather than untrusted input. On the SCORE plane this
  was the worst case: injected axis JSON placed right after the broken
  fence reaches `extractScore`/`decideVerdict` with no caller-side
  validation point, so a crafted artifact could forge its own score and
  flip a `cut` verdict to `keep`.

  Added `fenceArtifact(text)` (`score.mjs`, exported alongside
  `renderPersona`/`extractJsonObject` for `spawn.mjs`/`junction.mjs` to
  import) that neutralizes any internal run of 3-or-more `"` characters
  (inserting a zero-width space between each) before wrapping the text in
  `"""` fences — deterministic, visually lossless, and guarantees the only
  `"""` substrings in the built prompt are the two intended fences. All
  three call sites now go through the shared helper. Added
  `test/fence-injection.test.mjs` with a regression test per call site
  (score/spawn/junction) plus a test specifically asserting the injected
  axis JSON on the score plane cannot reach the reply-parsing path as if it
  were the model's own output.

### Fixed

- **Polynomial ReDoS in the markdown-fence regex of `extractJsonObject()`
  ([#122](https://github.com/Kromatic-Innovation/panelist/issues/122), CodeQL alert 10, `js/polynomial-redos`, high).** The regex in
  `src/lib/score.mjs` carried an ambiguous quantifier pair — a `\s*` sitting
  immediately before the lazy `([\s\S]*?)` — so an unterminated fence followed
  by a long whitespace run made the engine retry every split point between the
  two, giving quadratic time in the length of that run. Reachable from
  untrusted input: `extractJsonObject` parses model reply text (via
  `extractScore`), which in a panel run can carry attacker-influenced artifact
  content. The `\s*` is dropped; it was redundant, since the next line already
  does `fence[1].trim()`. Behavior-identical for every input (both patterns
  accept the same language, and the only difference — whether leading
  whitespace lands in `\s*` or in the capture group — is erased by that
  `trim()`), so no existing test changed. Measured on a 50k-space
  unterminated fence: ~280ms before, ~0.2ms after (~4.7s vs. ~0.1ms at 200k).
  Regression coverage in `test/score-units.test.mjs`.

- **The honesty caveat is now auto-stamped on every public output surface,
  not just some of them ([#81](https://github.com/Kromatic-Innovation/panelist/issues/81)).** An audit found 8 public surfaces that did
  not carry the `honesty` field despite the docs/README claiming "every
  panel output auto-stamps the caveat":
  - `score()`/`scoreCandidate()` with a custom `deps.fallback` — the
    caller's callback replaced the built-in `neutralFallback` wholesale,
    losing the stamp. The call site now post-processes the callback's
    return through `stampHonesty` (idempotent, so the built-in fallback
    path is unaffected).
  - `rankCandidatesWith()` — the inner per-candidate `.evaluation` objects
    were already stamped, but the returned `{ shortlist, cut }` wrapper
    (the actual cut-list product) was not. Now stamped.
  - `spawn()` — the returned invocation-contract wrapper is now stamped.
    `runPersona()` (`runner.mjs`) delegates to `spawn` unmodified, so it
    inherits the stamp.
  - `runJunctionLoop()` — the returned top-level envelope is now stamped.
    The nested `trace` (and its per-turn reactions) is deliberately left
    UNstamped: its key set is locked (`REACTION_KEYS`/`TRACE_KEYS`,
    `junction-schema.mjs`) and consumers assert it exactly.
  - `aggregateJunctionTraces()` — the returned rollup object is now
    stamped.
  - `calibratePersonas()` — the result already carried honesty *language*
    in its `note` field, but not a `honesty` field, and the note's "NOT
    validation" (uppercase) didn't match the case-sensitive
    `HONESTY_MARKER` ("not validation"). Rather than reshaping `note`, an
    `honesty` field is now added additively via `stampHonesty`.
  - `score()`'s default path and its built-in `neutralFallback` were
    already correctly stamped and are unchanged.

  Added a table-driven test (`test/honesty-surfaces.test.mjs`) that runs
  every one of these surfaces offline and asserts
  `assertHonestyStamped(result).ok === true`, so a future surface added
  without a stamp fails CI. The junction trace's un-stamped status and the
  locked `TRACE_KEYS`/`REACTION_KEYS` are also asserted there. Also updated
  all three copies of the `spawn` response-wrapper contract
  (`docs/invocation-contract.md`, `.claude/agents/persona.md`,
  `src/lib/spawn.mjs`'s JSDoc) to include the `honesty` field, and rewrote
  `docs/invocation-contract.md`'s "Forward-compat" note (previously said
  the stamp was "not yet added") to describe the now-shipped behavior.

- **CI now actually runs `npm run drift`, matching what CONTRIBUTING.md
  claimed all along ([#83](https://github.com/Kromatic-Innovation/panelist/issues/83)).** `CONTRIBUTING.md` asserted CI runs both
  `npm test` and `npm run drift` and gates on both, but `ci.yml` only ran
  `node --test test/*.test.mjs` — the drift check (`src/lib/drift-check.mjs`,
  a real CLI that resolves `process.exit(1)` on failure) was wired into
  `package.json` but invoked by no workflow, so a drifted/invalid persona
  record could merge without CI ever noticing. Added `npm run drift` as a
  second step in the same CI job. Added a test
  (`test/drift.test.mjs`) that constructs a deliberately-broken record and
  asserts `scanRepo` reports `ok: false` for it, proving the gate actually
  fails on drift rather than always exiting 0.

- **`checkHonesty` had zero call sites — the batch honesty-stamp guardrail
  shipped but nothing ran it ([#86](https://github.com/Kromatic-Innovation/panelist/issues/86)).** `drift-check.mjs`'s `checkHonesty`
  (added alongside #6/#81's per-surface stamping) takes a batch of panel
  summaries/envelopes and reports which omit the honesty caveat, but it was
  never invoked by `main()`, any test, or CI — exactly the kind of gap that
  let [#81](https://github.com/Kromatic-Innovation/panelist/issues/81)'s stamping hole go unnoticed. `checkHonesty` is intentionally NOT
  wired into `drift-check.mjs`'s `main()`/`scanRepo` (those scan repo
  records, not panel summaries; forcing it in there would be wrong). Added
  `test/honesty-gate.test.mjs`, which builds a real batch from every
  execution plane (`score`, `rankCandidatesWith`, `spawn`,
  `runJunctionLoop`, `aggregateJunctionTraces`, `calibratePersonas`) offline,
  asserts `checkHonesty` passes it, then mixes in a deliberately-unstamped
  summary and asserts `checkHonesty` fails with the exact offending
  index/indices — so the gate can now actually fail, and does. This test
  runs under `node --test test/*.test.mjs`, which CI already gates on.
  Also corrected the three prose references to this guardrail
  (`src/index.mjs`'s header comment and `checkHonesty` re-export comment,
  `drift-check.mjs`'s module docstring) so none of them implies
  `main()`/the CLI runs it — they now say the guardrail is exercised in CI
  by the test suite.

- **`package.json`'s version and `PANELIST_VERSION` could drift silently
  ([#88](https://github.com/Kromatic-Innovation/panelist/issues/88)).** The two are kept in sync by a manual release step
  (`CONTRIBUTING.md`), but nothing asserted they matched. Added
  `test/version.test.mjs`, which fails if `src/index.mjs`'s
  `PANELIST_VERSION` diverges from `package.json`'s `version`. Also removed
  a stray `// eslint-disable-next-line no-console` in `drift-check.mjs`'s
  `main()` — the repo has no eslint anywhere, so the directive suppressed a
  rule no tool evaluates.

## [0.3.0] - 2026-07-28

**Breaking.** Bumped as a MINOR under pre-1.0 semantics (see above) because it
changes default behavior for existing callers of `spawn`/`runPersona`.

### Changed

- **Persona tool isolation is now deny-by-default ([#72](https://github.com/Kromatic-Innovation/panelist/issues/72)).** Previously, a
  persona's isolation from ambient tools (an MCP memory server, web search,
  filesystem search) was enforced by prompt instruction only — if the host
  running `spawn`/`runPersona` granted tools, nothing in panelist's output
  revealed it, and a contaminated verdict looked identical to a clean one.
  `spawn(personaId, opts, deps)` and `runPersona` now grant **no tools** by
  default; callers opt in explicitly via `opts.tools: [...]` (or a shared
  `deps.toolGate`). Wildcard/"grant everything" values throw, so a
  tool-discovery/tool-search capability can never be implicitly reopened by
  granting some other tool — isolation is closed under discovery.
- **New `isolation` field on every `spawn`/`runPersona`/`score`/`scoreCandidate`
  envelope:** `{ tools: string[], denied: { tool, reviewer, at }[] }`.
  `tools` is the effective granted set (`[]` = fully isolated); `denied`
  reports attempted-but-denied tool calls rather than swallowing them. New
  module `src/lib/isolation.mjs` (`resolveEffectiveTools`, `isToolGranted`,
  `recordDenial`, `createToolGate`, `buildIsolationEnvelope`, `unionTools`) is
  the deny/allow decision as an independent, testable unit, exported from
  `src/index.mjs`.
- **The multi-turn junction plane is now gated too ([#75](https://github.com/Kromatic-Innovation/panelist/issues/75)).** `runJunctionLoop`
  reached the injected model client with no allowlist, no gate, and no
  `isolation` field on its result — a hole in the same guarantee the rest of
  this release ships, and the worst case for it (a persona holds ambient tool
  access across every turn of a walk, with no envelope at all to inspect
  afterward). `runJunctionLoop` now threads `opts.tools`/`opts.toolGate`
  through the same `isolation.mjs` gate `spawn` uses, routes every per-turn
  `client.complete()` call through it, and returns
  `isolation: { tools, denied }` on every stop path — bail, patience-budget
  exhaustion, terminal, and invalid-decision alike.
- **The programmatic scoring plane is now gated too, closing the last hole
  ([#77](https://github.com/Kromatic-Innovation/panelist/issues/77)).** `scoreCandidate`/`score` accepted `deps.tools` and reported it in
  the `isolation` envelope as granted, but never forwarded it to the injected
  panel and never checked anything — `isolation.denied` was hardcoded `[]`.
  An envelope reporting enforcement it never performed is worse than no
  envelope: it turned "unknown" into a false "verified". `scoreCandidate` now
  builds a `createToolGate` from `deps.tools`/`deps.toolGate`, forwards the
  gated tool set to every `panelist.complete()` call, and merges the gate's
  own denials with adapter-reported `res.deniedToolCalls` into the envelope —
  the same posture `spawn`/`runJunctionLoop` already had. The neutral/
  heuristic-fallback path (no model client invoked) is unchanged: it still
  emits `{ tools: [], denied: [] }` unconditionally, which is honest because
  no client is ever called on that path.
- Documented the isolation guarantee in the README next to the honesty
  caveat — "a persona sees the artifact and nothing else" is now a structural
  claim, not an aspiration.
- README broadened from a readers-and-drafts framing to synthetic users of
  any artifact ([#73](https://github.com/Kromatic-Innovation/panelist/issues/73)): the opening use-case paragraph, the use-cases list (now
  spanning copy, interface/flow, commercial, developer-facing, and decision
  review), and the `business` pack's motivation no longer read as prose-only.
  The honesty caveat itself is unchanged. `package.json`'s `description` and
  the repository "About" blurb were updated to match, so registry/GitHub copy
  doesn't re-seed the narrow framing.

## [0.2.1] - 2026-07-24

Release-pipeline verification patch. **No source, API, documentation, or
behavioural changes** — the published tarball is byte-identical to `0.2.0`.
The only commits since that tag touch `.github/workflows/`, `.gitignore`, and
`package-lock.json`, none of which ship (`files` is `["src", "packs"]`, and
README is unchanged).

This release exists to exercise the npm **trusted-publishing** path end to end.
Every prior CI publish attempt failed: the npm Trusted Publisher for this
package had an `Environment name` of `main`, while `release.yml` declares no
`environment:`, so the OIDC token carried no environment claim and the
mismatch surfaced as an opaque `404 PUT` rather than an auth error. `0.2.0`
itself was published manually as a result. With the Trusted Publisher
corrected to a blank environment, this is the first release that can prove the
automated path works — and a version bump is required because npm refuses to
re-publish an existing version.

### Changed

- CI only, nothing shipped: adopted the canonical Internal Platform
  `promote-main.yml`; committed `package-lock.json` so `npm ci` is reproducible;
  gitignored the generated `.agents/` and `.codex/` directories; pinned the
  release workflow to the `npm@11` line (npm ≥ 11.5.1 is the trusted-publishing
  floor, and `npm@latest` is now 12, which drops Node 20).

### Note

The proposal to replace this repo's inline `release.yml` with a shared
cross-repo reusable workflow was **withdrawn** ([#59](https://github.com/Kromatic-Innovation/panelist/issues/59), PR [#62](https://github.com/Kromatic-Innovation/panelist/issues/62)): a public repo
cannot call a reusable workflow hosted in a private one, so it could never
execute. The shared-template goal moves to a sync-and-drift-check model
(code-workspace-config#1559), leaving this repo's working inline workflow in
place.

## [0.2.0] - 2026-07-21

New MINOR release (pre-1.0 semantics — see above): the multi-turn **junction
contract** subsystem landed as a new public feature across [#46](https://github.com/Kromatic-Innovation/panelist/issues/46)/#47/#48, so this
is the release it belongs to, distinct from the `0.1.1` docs-only patch. Bundles
the still-unreleased leak-sweep documentation fixes into the same version rather
than splitting them into a separate tag.

### Added

- **Junction contract** — a multi-turn, structural-information-barrier engagement
  primitive that reveals one junction at a time. New public exports from
  `src/index.mjs`:
  - `runJunctionLoop`, `BAIL` (`src/lib/junction.mjs`) — the generic
    junction-graph + loop-runner that drives a hub-and-spoke or linear walk and
    lets a persona bail out early.
  - `ENGAGEMENT`, `REACTION_KEYS`, `TRACE_KEYS`, `deriveEngagement`,
    `normalizeEngagement`, `reactionFrom`, `buildTrace`, `aggregateJunctionTraces`
    (`src/lib/junction-schema.mjs`) — the generic reaction/decision schema,
    run-level trace builder, and cross-run aggregation. The engine emits
    mechanics; consumers own interpretation via `runJunctionLoop`'s `onComplete`
    hook.
- Junction contract documentation (`docs/junction-contract.md`) and two runnable
  examples (`examples/junction-branching.mjs`, `examples/junction-linear-chain.mjs`).

### Fixed

- Completed the internal-tracker leak sweep: removed the residual internal
  issue-tracker IDs and version codenames left in the README Status line and
  five source-file headers (`src/index.mjs`, `src/lib/register.mjs`,
  `src/lib/score.mjs`, `src/lib/honesty.mjs`, `src/lib/drift-check.mjs`).
  Comment/doc-only — no behaviour change. Public `panelist#N` references are
  preserved.
- Removed the obsolete internal `PORTING.md` port-plan doc (the port it
  described is complete; it leaked internal codenames and tracking IDs into
  this public repo).
- Pointed the README npm badge at the public npm package page instead of
  GitHub Packages, matching the public-npm install instructions.
- Documented that `publishConfig.registry` in `package.json` is intentionally
  pinned to GitHub Packages and is deliberately stripped by `release.yml`
  before the public-npm publish.

## [0.1.1] - 2026-07-20

Documentation-only patch release. No API or behavioural changes — this release
exists to ship the corrected public-facing docs to npm consumers, since README
content only reaches `npm i panelist` on a new publish (the docs fixes landed
in the repo after `0.1.0` was published).

- Fixed the README install instructions to match the live public-npm publish
  (`npm i panelist`), replacing the stale GitHub-Packages-only, token-gated
  install path that shipped in the `0.1.0` tarball.
- Added the hero illustration and the use-case / differentiator / "why"
  framing to the README.

## [0.1.0] - 2026-07-20

Initial extraction of panelist as a standalone library.

- Cross-model synthetic persona panel, built to counter same-model
  self-preference/sycophancy bias by default.
- Single-turn invocation contract (task/response envelope) decoupling
  persona identity from the task supplied at call time.
- Generic runner (`src/lib/runner.mjs`) that drives any registered persona
  by id for the agentic plane, with no per-persona agent files.
- v2 behavioural persona schema (`rewards` / `punishes` / `quitsWhen`) with
  an auto-stamped usage-honesty header on every panel output.
- Calibration harness for joining synthetic verdicts to real downstream
  signal and ranking personas by predictive accuracy rather than affect.
- Honesty guardrails and drift checking (`npm run drift`) to keep persona
  and schema records consistent.
- Example persona packs (`packs/review`, `packs/business`) shipped as
  illustrative rosters only.
