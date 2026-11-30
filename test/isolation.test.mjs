import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DISCOVERY_TOOLS,
  resolveEffectiveTools,
  isToolGranted,
  recordDenial,
  createToolGate,
  buildIsolationEnvelope,
  normalizeReportedToolsUsed,
  createToolsUsedAccumulator,
  createIsolationTracker,
  unionTools,
} from "../src/lib/isolation.mjs";

// ── createIsolationTracker (internal single merge point) ─────────────────────

test("createIsolationTracker: a denial reported on a usable response is merged", () => {
  const tracker = createIsolationTracker(createToolGate({ tools: ["a"] }));
  tracker.record({ ok: true, text: "x", deniedToolCalls: ["recall"], toolsUsed: [] }, "p1");
  const env = tracker.envelope();
  assert.deepEqual(env.denied.map((d) => [d.tool, d.reviewer]), [["recall", "p1"]]);
  assert.deepEqual(env.tools, ["a"]);
  assert.deepEqual(env.used, []);
});

test("createIsolationTracker: a denial reported on an unusable response (ok:false) is merged too", () => {
  const tracker = createIsolationTracker(createToolGate());
  tracker.record({ ok: false, reason: "boom", deniedToolCalls: ["recall", { tool: "web", at: "2026-01-01T00:00:00.000Z" }] }, "p1");
  const env = tracker.envelope();
  assert.deepEqual(env.denied.map((d) => d.tool), ["recall", "web"]);
  assert.equal(env.denied[1].at, "2026-01-01T00:00:00.000Z");
  assert.equal(env.used, null, "an unreporting response nulls used");
});

test("createIsolationTracker: a null or undefined res does not throw and nulls used", () => {
  for (const res of [null, undefined]) {
    const tracker = createIsolationTracker(createToolGate());
    tracker.record({ ok: true, text: "x", toolsUsed: [] }, "p1");
    assert.doesNotThrow(() => tracker.record(res, "p1"));
    const env = tracker.envelope();
    assert.equal(env.used, null);
    assert.deepEqual(env.denied, []);
  }
});

test("createIsolationTracker: envelope() puts the gate's denials before reported ones and reads gate.denied lazily", () => {
  const gate = createToolGate({ reviewer: "gate" });
  const tracker = createIsolationTracker(gate);
  tracker.record({ ok: true, text: "x", deniedToolCalls: ["reported"], toolsUsed: [] }, "p1");
  // The gate records a denial AFTER record(): envelope() must still see it.
  gate.check("gate-denied");
  assert.deepEqual(tracker.envelope().denied.map((d) => d.tool), ["gate-denied", "reported"]);
});

// ── resolveEffectiveTools ────────────────────────────────────────────────────

test("resolveEffectiveTools: omitted/undefined/null resolves to [] (deny by default)", () => {
  assert.deepEqual(resolveEffectiveTools(undefined), []);
  assert.deepEqual(resolveEffectiveTools(null), []);
});

test("resolveEffectiveTools: an explicit array is the effective allowlist (permitted)", () => {
  assert.deepEqual(resolveEffectiveTools(["web", "recall"]), ["web", "recall"]);
});

test("resolveEffectiveTools: dedupes and trims", () => {
  assert.deepEqual(resolveEffectiveTools([" web ", "web", "recall"]), ["web", "recall"]);
});

test("resolveEffectiveTools: throws on wildcard/boolean grants (no implicit 'everything')", () => {
  assert.throws(() => resolveEffectiveTools("*"), /wildcard/);
  assert.throws(() => resolveEffectiveTools("all"), /wildcard/);
  assert.throws(() => resolveEffectiveTools("ANY"), /wildcard/);
  assert.throws(() => resolveEffectiveTools(true), /wildcard/);
  assert.throws(() => resolveEffectiveTools(["web", "*"]), /wildcard/);
});

test("resolveEffectiveTools: throws on malformed tool ids", () => {
  assert.throws(() => resolveEffectiveTools([""]), /invalid tool identifier/);
  assert.throws(() => resolveEffectiveTools([42]), /invalid tool identifier/);
  assert.throws(() => resolveEffectiveTools("web"), /must be an array/);
});

test("resolveEffectiveTools: throws on a wildcard nested anywhere in the array, not just as the sole entry", () => {
  assert.throws(() => resolveEffectiveTools(["*"]), /wildcard/);
  assert.throws(() => resolveEffectiveTools(["web", "recall", "*"]), /wildcard/);
});

test("resolveEffectiveTools: throws on non-array object grant shapes (not just booleans/strings)", () => {
  assert.throws(() => resolveEffectiveTools({}), /must be an array/);
  assert.throws(() => resolveEffectiveTools({ tools: ["web"] }), /must be an array/);
  assert.throws(() => resolveEffectiveTools(new Proxy({}, {})), /must be an array/);
  assert.throws(() => resolveEffectiveTools(Symbol("all")), /must be an array/);
  assert.throws(() => resolveEffectiveTools(42), /must be an array/);
});

// ── isToolGranted / closed under discovery ───────────────────────────────────

test("isToolGranted: exact match only", () => {
  assert.equal(isToolGranted("web", ["web"]), true);
  assert.equal(isToolGranted("recall", ["web"]), false);
});

test("discovery capability is NOT implicitly grantable by granting some other tool", () => {
  const granted = resolveEffectiveTools(["web", "recall"]);
  for (const discoveryTool of DISCOVERY_TOOLS) {
    assert.equal(
      isToolGranted(discoveryTool, granted),
      false,
      `${discoveryTool} must not be reachable via an unrelated grant`,
    );
  }
});

test("a discovery capability CAN be granted, but only by naming it explicitly", () => {
  const granted = resolveEffectiveTools(["tool-search"]);
  assert.equal(isToolGranted("tool-search", granted), true);
  // still exact-match: a sibling discovery id is not swept in
  assert.equal(isToolGranted("list-tools", granted), false);
});

// ── recordDenial / buildIsolationEnvelope ────────────────────────────────────

test("recordDenial builds the locked {tool, reviewer, at} shape with an ISO timestamp", () => {
  const d = recordDenial("recall", "drive-by-installer");
  assert.equal(d.tool, "recall");
  assert.equal(d.reviewer, "drive-by-installer");
  assert.match(d.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
});

test("buildIsolationEnvelope always returns arrays, never undefined", () => {
  assert.deepEqual(buildIsolationEnvelope(undefined, undefined), { tools: [], denied: [], used: null, unexpected: [] });
  assert.deepEqual(buildIsolationEnvelope(["web"], [{ tool: "recall", reviewer: "x", at: "t" }]), {
    tools: ["web"],
    denied: [{ tool: "recall", reviewer: "x", at: "t" }],
    used: null,
    unexpected: [],
  });
});

// ── createToolGate: the exported, independently testable deny/allow unit ────

test("createToolGate: default (no tools) denies every check and records the attempt", () => {
  const gate = createToolGate({ reviewer: "drive-by-installer" });
  assert.deepEqual(gate.tools, []);
  assert.equal(gate.check("recall"), false);
  assert.deepEqual(gate.denied, [{ tool: "recall", reviewer: "drive-by-installer", at: gate.denied[0].at }]);
});

test("createToolGate: explicit allowlist permits a granted tool and does not record a denial", () => {
  const gate = createToolGate({ tools: ["recall"], reviewer: "drive-by-installer" });
  assert.equal(gate.check("recall"), true);
  assert.deepEqual(gate.denied, []);
});

test("createToolGate: granting one tool does not implicitly grant a discovery tool", () => {
  const gate = createToolGate({ tools: ["recall"], reviewer: "drive-by-installer" });
  assert.equal(gate.check("recall"), true);
  for (const discoveryTool of DISCOVERY_TOOLS) {
    assert.equal(gate.check(discoveryTool), false);
  }
  // every discovery attempt above was recorded as a denial, not swallowed
  assert.equal(gate.denied.length, DISCOVERY_TOOLS.length);
  assert.ok(gate.denied.every((d) => d.reviewer === "drive-by-installer"));
});

test("createToolGate: propagates resolveEffectiveTools' wildcard rejection", () => {
  assert.throws(() => createToolGate({ tools: "*" }), /wildcard/);
});

// ── unionTools ────────────────────────────────────────────────────────────

test("unionTools: accumulates isolation.tools across records into the effective set", () => {
  const records = [
    { isolation: { tools: ["web"] } },
    { isolation: { tools: ["recall", "web"] } },
    { isolation: { tools: [] } },
    {}, // no isolation field at all — tolerated
  ];
  assert.deepEqual(unionTools(records).sort(), ["recall", "web"]);
});

test("unionTools: empty input returns []", () => {
  assert.deepEqual(unionTools([]), []);
  assert.deepEqual(unionTools(undefined), []);
});

// PANEL_VERDICT_SPEC 1.2 lock-in (zenodotus#82): isolation.tools is the
// EFFECTIVE set applied uniformly across reviewers, not a union across
// differentiated per-reviewer allowlists. Mirrors the test zenodotus landed,
// so the two independent implementations cannot drift on what the field means.
test("isolation.tools is panel-wide: two reviewers under one config resolve to identical allowlists", () => {
  const config = { tools: ["web", "recall"] };

  const first = createToolGate({ ...config, reviewer: "skeptic" });
  const second = createToolGate({ ...config, reviewer: "champion" });

  // Same config + different reviewer id => same allowlist, always.
  assert.deepEqual(first.tools, second.tools);
  assert.deepEqual(first.tools, ["web", "recall"]);

  // The reviewer identifier is attribution-only: it must not widen or narrow
  // what is granted, only label who was denied.
  assert.equal(first.check("web"), true);
  assert.equal(second.check("web"), true);
  assert.equal(first.check("shell"), false);
  assert.equal(second.check("shell"), false);
  assert.deepEqual(
    first.denied.map((d) => d.reviewer),
    ["skeptic"],
  );
  assert.deepEqual(
    second.denied.map((d) => d.reviewer),
    ["champion"],
  );

  // And the panel-level value over both records is that same effective set —
  // accumulation adds nothing here precisely because nothing differentiates.
  const panelTools = unionTools([
    { isolation: { tools: first.tools } },
    { isolation: { tools: second.tools } },
  ]);
  assert.deepEqual(panelTools, ["web", "recall"]);
});

// ── toolsUsed reporting (panelist#278) ───────────────────────────────────────

test("normalizeReportedToolsUsed: an array is a report; non-string entries are dropped", () => {
  assert.deepEqual(normalizeReportedToolsUsed({ toolsUsed: ["lookup", 3, null, "web", { tool: "x" }] }), ["lookup", "web"]);
  assert.deepEqual(normalizeReportedToolsUsed({ toolsUsed: [] }), []);
});

test("normalizeReportedToolsUsed: omitted or non-array means not reported (null, never [])", () => {
  assert.equal(normalizeReportedToolsUsed({ ok: true, text: "x" }), null);
  assert.equal(normalizeReportedToolsUsed({ toolsUsed: "lookup" }), null);
  assert.equal(normalizeReportedToolsUsed({ toolsUsed: { lookup: true } }), null);
  assert.equal(normalizeReportedToolsUsed({ toolsUsed: null }), null);
  assert.equal(normalizeReportedToolsUsed(null), null);
  assert.equal(normalizeReportedToolsUsed(undefined), null);
});

test("buildIsolationEnvelope: used is sorted and de-duplicated; unexpected is the out-of-allowlist part", () => {
  const env = buildIsolationEnvelope(["web"], [], ["web", "lookup", "web", 7, "a"]);
  assert.deepEqual(env.used, ["a", "lookup", "web"]);
  assert.deepEqual(env.unexpected, ["a", "lookup"]);
});

test("buildIsolationEnvelope: unexpected uses isToolGranted's exact-match rule", () => {
  const env = buildIsolationEnvelope(["web"], [], ["Web", " web", "web"]);
  assert.deepEqual(env.unexpected, [" web", "Web"]);
});

test("buildIsolationEnvelope: used null (not reported) vs [] (reported nothing) stay distinct", () => {
  const notReported = buildIsolationEnvelope(["web"], []);
  assert.equal(notReported.used, null);
  assert.deepEqual(notReported.unexpected, []);
  assert.equal(buildIsolationEnvelope([], [], null).used, null);
  assert.equal(buildIsolationEnvelope([], [], "lookup").used, null);
  const empty = buildIsolationEnvelope(["web"], [], []);
  assert.deepEqual(empty.used, []);
  assert.deepEqual(empty.unexpected, []);
});

test("createToolsUsedAccumulator: union when every call reports, null when any call does not", () => {
  const all = createToolsUsedAccumulator();
  all.add({ toolsUsed: ["b", "a"] });
  all.add({ toolsUsed: [] });
  all.add({ toolsUsed: ["a", "c"] });
  assert.deepEqual(all.used(), ["a", "b", "c"]);

  const one = createToolsUsedAccumulator();
  one.add({ toolsUsed: ["a"] });
  one.add({ ok: true, text: "no report" });
  one.add({ toolsUsed: ["b"] });
  assert.equal(one.used(), null);

  assert.deepEqual(createToolsUsedAccumulator().used(), [], "no call means nothing was invoked");
});
