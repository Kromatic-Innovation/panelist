// score-usage.test.mjs — a custom `usage` string passed to
// registerPersonas({ usage }) must reach every score-plane output surface
// (panelist#300). Before the fix score.mjs stamped the static USAGE_HEADER, so
// the README's "stamped on every panel output" claim was false for score(),
// rankCandidatesWith() and the neutral fallback, while spawn/junction/calibrate
// already honoured it.
//
// The register keeps its usage string in module-level state, so every test
// resets it with clearRegistry() in a finally block; a leak would change what
// every later test file in the same process stamps.

import { test } from "node:test";
import assert from "node:assert/strict";

import { score, rankCandidatesWith } from "../src/lib/score.mjs";
import { registerPersonas, clearRegistry } from "../src/lib/register.mjs";
import { USAGE_HEADER } from "../src/lib/schema.mjs";
import { HONESTY_MARKER } from "../src/lib/honesty.mjs";
import { fixedScorer, deadClient } from "./_helpers.mjs";
import reviewPack from "../packs/review/index.mjs";

const RUBRIC = {
  axes: ["resonance", "clarity", "credibility", "scrollStop"],
  killAxes: ["clarity", "credibility"],
  killFloor: 4.0,
  cut_threshold: 5.0,
};
const GOOD = { resonance: 8, clarity: 8, credibility: 8, scrollStop: 8 };
const cand = { text: "A clear, grounded artifact under review." };

const CUSTOM = "Internal pre-filter only; sign-off belongs to a human reviewer.";
const COMPOSED = `${CUSTOM} ${USAGE_HEADER}`;

async function withUsage(usage, fn) {
  try {
    registerPersonas({ usage });
    return await fn();
  } finally {
    clearRegistry();
  }
}

test("score() stamps the registered custom usage, then the standard caveat", async () => {
  await withUsage(CUSTOM, async () => {
    const panel = [fixedScorer("claude-3-5-sonnet", GOOD), fixedScorer("gpt-4o", GOOD)];
    const res = await score(cand, reviewPack.slice(0, 2), RUBRIC, { retries: 0, panel });
    assert.equal(res.honesty, COMPOSED);
  });
});

test("a custom usage that already contains the honesty marker is used as-is on the score plane", async () => {
  const own = `Our own caveat: this is ${HONESTY_MARKER}, so read it as a pre-filter.`;
  await withUsage(own, async () => {
    const panel = [fixedScorer("claude-3-5-sonnet", GOOD), fixedScorer("gpt-4o", GOOD)];
    const res = await score(cand, reviewPack.slice(0, 2), RUBRIC, { retries: 0, panel });
    assert.equal(res.honesty, own);
  });
});

test("the neutral fallback stamps the registered custom usage", async () => {
  await withUsage(CUSTOM, async () => {
    const panel = [deadClient("claude-x"), deadClient("gpt-y")];
    const res = await score(cand, reviewPack.slice(0, 1), RUBRIC, { retries: 0, panel });
    assert.equal(res.fallback, true);
    assert.equal(res.honesty, COMPOSED);
  });
});

test("a custom deps.fallback is re-stamped with the registered custom usage", async () => {
  await withUsage(CUSTOM, async () => {
    const panel = [deadClient("claude-x")];
    const fallback = () => ({ aggregate: { overall: 0 }, honesty: "dropped by the callback" });
    const res = await score(cand, reviewPack.slice(0, 1), RUBRIC, { retries: 0, panel, fallback });
    assert.equal(res.honesty, COMPOSED);
  });
});

test("rankCandidatesWith stamps the registered custom usage on the wrapper and each evaluation", async () => {
  await withUsage(CUSTOM, async () => {
    const panel = [fixedScorer("claude-3-5-sonnet", GOOD), fixedScorer("gpt-4o", GOOD)];
    const ranked = await rankCandidatesWith([cand, { text: "A second candidate." }], reviewPack.slice(0, 2), RUBRIC, {
      retries: 0,
      panel,
    });
    assert.equal(ranked.honesty, COMPOSED);
    const evaluations = [...ranked.shortlist, ...ranked.cut].map((e) => e.evaluation);
    assert.equal(evaluations.length, 2);
    for (const evaluation of evaluations) assert.equal(evaluation.honesty, COMPOSED);
  });
});

test("with no custom usage registered, score() still stamps exactly the standard caveat", async () => {
  try {
    clearRegistry();
    const panel = [fixedScorer("claude-3-5-sonnet", GOOD), fixedScorer("gpt-4o", GOOD)];
    const res = await score(cand, reviewPack.slice(0, 2), RUBRIC, { retries: 0, panel });
    assert.equal(res.honesty, USAGE_HEADER);
  } finally {
    clearRegistry();
  }
});

test("clearRegistry() resets the usage so a custom string does not leak to later calls", async () => {
  await withUsage(CUSTOM, async () => {});
  const panel = [fixedScorer("claude-3-5-sonnet", GOOD)];
  const res = await score(cand, reviewPack.slice(0, 1), RUBRIC, { retries: 0, panel });
  assert.equal(res.honesty, USAGE_HEADER);
});
