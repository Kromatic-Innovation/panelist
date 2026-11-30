# Architecture

How panelist is put together, and which of its oddities are deliberate.

> **What this document is.** A durable map: module boundaries, the dependency graph, and the design invariants that explain *why* the code looks the way it does. It deliberately contains **no line numbers, no metrics, and no findings** — those go stale on every edit. It needs updating only when a module is added, removed, or re-layered, or when an invariant below stops being true.

## The three planes

panelist invokes a persona three ways. All three consume the **same** persona identity from the register, and none of them bundle a model provider — the client is always injected.

| Plane | Entry point | Shape | Use for |
|---|---|---|---|
| **Programmatic** | `score` / `scoreCandidate` | Every persona x every panelist, aggregated to a keep/cut verdict | Ranking or gating many candidates against a fixed rubric |
| **Agentic, single-turn** | `spawn` / `runPersona` | One persona, one turn, one wrapper | "Would *this* persona stop reading here?" |
| **Agentic, multi-turn** | `runJunctionLoop` | A persona walks a decision graph one junction at a time | "Will you read the next one?" — books, posts, flows |

`runPersona` is a thin front door onto `spawn`, keyed by persona id. It holds no logic of its own, by design — there is one generic runner, not one agent file per persona.

## Module dependency graph

```mermaid
graph TD
  index["index.mjs<br/>public surface, re-export only"]
  schema["schema.mjs"]
  isolation["isolation.mjs"]
  jconst["junction-constants.mjs"]
  register["register.mjs"]
  score["score.mjs"]
  honesty["honesty.mjs"]
  spawn["spawn.mjs"]
  runner["runner.mjs"]
  junction["junction.mjs"]
  jschema["junction-schema.mjs"]
  drift["drift-check.mjs"]
  calibrate["calibrate.mjs"]
  packs["packs/*"]

  index --> schema & isolation & register & score & honesty & spawn & runner & junction & jschema & drift & calibrate
  register --> schema
  score --> isolation
  score --> honesty
  honesty --> schema
  honesty --> register
  calibrate --> honesty
  spawn --> register
  spawn --> score
  spawn --> isolation
  spawn --> honesty
  runner --> register
  runner --> spawn
  junction --> score
  junction --> isolation
  junction --> jschema
  junction --> jconst
  junction --> honesty
  jschema --> jconst
  jschema --> honesty
  drift --> schema
  drift --> honesty
  drift -.->|dynamic import| packs
```

### Layers

The **May import from** column is the machine-readable one: `test/architecture-doc.test.mjs` parses its `L<n>` tokens (and the literals `nothing` / `all`) and fails if any real `./*.mjs` import in `src/` falls outside the layer it names.

| Layer | Modules | May import from |
|---|---|---|
| **L0** pure leaf | `schema`, `isolation`, `junction-constants` | nothing |
| **L1** state | `register` | L0 |
| **L2** engines / stats | `score`, `honesty`, `calibrate` | L0, L1, L2 |
| **L3** invocation planes | `spawn`, `junction`, `junction-schema` | L0, L1, L2, L3 |
| **L4** front doors | `runner`, `drift-check` | L0, L1, L2, L3 |
| **L5** surface | `index.mjs` | all |

No module imports upward. A layer that names *itself* in its own **May import from** cell permits sibling edges within that layer — `score` importing `honesty`, and `junction` importing `junction-schema`, are the two that exist. Siblings are allowed but **cycles are not**: the same test walks the real import graph and fails on any cycle, which is what keeps a same-layer edge from quietly becoming a mutual one — `junction-constants` exists precisely because `junction` and `junction-schema` once did import each other, and its own module header says so.

**There is no network or database access anywhere in `src/`, and no filesystem access beyond one path comparison.** `src/` uses exactly two Node built-ins, both in `drift-check`: `node:url` (`fileURLToPath`) and `node:fs` (`realpathSync`), which together decide whether the module is being run directly as a CLI. `drift-check` also loads the shipped packs by dynamic `import()`. Every other module in `src/` is pure. Outside `src/`, tests use more built-ins: `node:test` and `node:assert` everywhere; `node:fs` to read files (`test/architecture-doc.test.mjs` reads this file and lists `src/lib/` to check them against each other; `test/types.test.mjs` reads the type declarations); `node:child_process`, `node:fs/promises`, `node:os`, `node:path` and `node:url` in `test/drift.test.mjs`, which runs the drift-check CLI in a temporary directory; `node:module` in `test/version.test.mjs`. The two example CLIs use `node:url` for their run-directly guard.

## Module contracts

| Module | Contract |
|---|---|
| `schema` | Defines and validates the v2 behavioural persona record; sole source of truth for required/forbidden fields and `USAGE_HEADER`. |
| `register` | Composes persona/rubric sources into a process-global registry, last-wins by id, failing fast on a malformed record. |
| `isolation` | Resolves a requested tool allowlist into an effective deny-by-default set, and returns a gate that decides and records denials. Also builds the per-run isolation envelope (via the internal `createIsolationTracker`) for all three planes. |
| `score` | Runs the persona x panelist matrix against a rubric; returns a keep/cut verdict — aggregated from the panel when enough of it reports, pinned closed when not — with a cross-model flag. |
| `spawn` | Invokes one registered persona for one model turn; returns the fixed invocation-contract wrapper. |
| `runner` | Resolves a persona by id and delegates to `spawn`. Holds no logic of its own. |
| `junction` | Walks a persona through a decision graph one junction at a time behind a structural information barrier, until bail / terminal / budget-exhausted / invalid-decision / max-turns. |
| `junction-schema` | Defines the interpretation-free per-turn reaction and run-level trace shapes; aggregates traces without collapsing dispersion. |
| `junction-constants` | Holds the constants shared by `junction` and `junction-schema` (the reserved `BAIL` decision id and `DEFAULT_MAX_TURNS`, the default hard turn cap). A pure leaf that imports nothing, so both can depend on it without a cycle. |
| `honesty` | Stamps, renders, and asserts the honesty caveat on panel output. |
| `calibrate` | Joins synthetic per-persona scores to an injected real signal; ranks personas by predictive usefulness. |
| `drift-check` | Validates this repo's own persona records against the schema; reports invalid and duplicate ids. |

## Design invariants

These explain the code's non-obvious choices. **Several look like defects and are not** — check here before "fixing" one.

### No provider is bundled, ever

The model client is injected at every call site, and the default client **throws** rather than running un-modelled. This is why there are no API keys, no HTTP client, and no runtime dependencies. Tests inject mocks; production injects a PromptFoo/LiteLLM-style adapter.

### Isolation is deny-by-default and closed under discovery

A persona is a cold reader; that signal only holds if it knows nothing beyond the artifact. So: no tools unless explicitly named, exact-match allowlist, **wildcards throw** rather than silently granting, and a tool-discovery capability is itself a tool that must be named explicitly. Denied attempts are *reported* in `isolation.denied`, never swallowed — a contaminated run must be visible, not indistinguishable from a clean one.

### The junction barrier is structural, not conventional

The loop only ever touches the junction it is standing on, and resolves that junction's content lazily. It never iterates all junctions and never pre-assembles the graph. An unchosen junction's content **cannot** leak into a prompt because no code path reads it. A sentinel test asserts this directly.

### Engine emits mechanics; consumers own interpretation

`junction-schema`'s trace carries only what happened: which junction, how engaged, what was chosen, where it stopped. No verdicts, no severities, no scores. All interpretation lives in the consumer's `onComplete` hook. The trace and per-turn reaction have **locked key sets asserted by tests** — adding a field to either breaks the split on purpose. If you want a consumer-specific field in the trace, it belongs in your hook instead.

### Dispersion is never averaged away

`aggregateJunctionTraces` returns a drop-off histogram and per-junction engagement counts — never a mean, score, star, or pass-rate. A consumer who wants a headline number computes it themselves and owns that reductive choice.

### The error-handling asymmetry is deliberate

| Module | Behavior | Why |
|---|---|---|
| `register` | **Throws** on a malformed record | A runtime compose call has a caller to hand the error to; degrading to empty would hide the bug |
| `drift-check` | **Never throws**; reports instead | A validator that dies on the first bad record can't report the rest |
| `spawn` / `junction` | **Throw** on an unusable client response | One persona failing has no panel to fall back on |
| `score` | **Counts** failures in `panelistsFailed` and continues | Attrition is data, not a crash; the survivors are still reported, and the verdict pins closed when too few of them are |

All four are correct. Don't unify them.

### Some duplication is load-bearing

`mean` and `round2` exist in both `score` and `calibrate`. This is deliberate and commented: de-duplicating would mean widening `score`'s public surface to export numeric helpers, which is the worse trade.

(The per-run isolation bookkeeping — merging adapter-reported denials, tracking tools used, building the envelope — was duplicated across `score`, `spawn` and `junction` and was **not** in this category. It has since been consolidated in `isolation`'s internal `createIsolationTracker`, which the three planes share, differing only in the reviewer string they pass. The tracker is not part of the public API.)

### The registry is a process-global singleton

`registerPersonas` composes into module-level state, last-wins by id. This replaced a bundled roster so consumers can layer private personas over public packs at runtime. `clearRegistry()` exists for test isolation. The known limitation: two consumers in one long-lived process will override each other, and the composed usage header is registration-order dependent. Every plane, `score` included, reads the usage header from the registry at stamp time — at the end of the run — so a `registerPersonas` call made while a run is in flight can change what that run stamps.

## Known structural issues

Tracked rather than hidden. Remove a row when its issue closes.

| Issue | What |
|---|---|
| Shared helpers live in `score` | `spawn` and `junction` import `renderPersona` and `extractJsonObject` from `score`. Two sibling planes depending on a third for shared primitives; those helpers are not scoring concerns. |

## Where the contract is written down

The invocation-contract wrapper shape is currently stated in **three** places with nothing binding them: `docs/invocation-contract.md`, `.claude/agents/persona.md`, and the JSDoc on `spawn`. A change to the wrapper must update all three by hand.
