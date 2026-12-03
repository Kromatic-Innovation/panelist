import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// panelist#308: develop can only require a merge queue if the workflow that
// produces the required "CI Required" check also runs on `merge_group`
// events, and none of its steps depend on pull-request-only context (which is
// empty on a queue batch). These assertions read the workflow text, so a
// later edit that drops the trigger or adds an unguarded PR-only step fails
// here before it can stall the queue.

const workflowsDir = new URL("../.github/workflows/", import.meta.url);
const read = (name) => readFileSync(new URL(name, workflowsDir), "utf8");
const workflows = readdirSync(workflowsDir).filter((f) => /\.ya?ml$/.test(f));

// Context that is unset (or misleading) on a merge_group event.
const PR_ONLY = /github\.head_ref|github\.base_ref|github\.event\.pull_request\b|github\.event\.number\b/;

const producers = workflows.filter((f) => /^\s+name:\s*CI Required\s*$/m.test(read(f)));

test("exactly one workflow produces the CI Required check (no path-filtered twin)", () => {
  assert.deepEqual(producers, ["ci.yml"]);
});

test("the CI Required workflow triggers on merge_group checks_requested", () => {
  const ci = read("ci.yml");
  const on = ci.match(/^on:\n((?:[ \t].*\n|\n)+)/m);
  assert.ok(on, "ci.yml has no `on:` block");
  assert.match(on[1], /^  merge_group:\n    types: \[checks_requested\]$/m);
  assert.match(on[1], /^  pull_request:$/m, "the pull_request trigger must stay");
  assert.doesNotMatch(on[1], /paths(-ignore)?:/, "a path filter would skip queue batches");
});

test("every line of the CI Required workflow that reads PR-only context is guarded", () => {
  const lines = read("ci.yml").split("\n");
  const unguarded = [];
  lines.forEach((line, i) => {
    if (!PR_ONLY.test(line)) return;
    // Accept only a step/job whose own `if:` excludes merge_group.
    const window = lines.slice(Math.max(0, i - 6), i + 1).join("\n");
    if (!/if:.*github\.event_name\s*!=\s*'merge_group'/.test(window)) unguarded.push(`${i + 1}: ${line.trim()}`);
  });
  assert.deepEqual(unguarded, []);
});

test("no concurrency group in the CI Required workflow is keyed on PR identity", () => {
  const ci = read("ci.yml");
  for (const m of ci.matchAll(/^\s*group:\s*(.+)$/gm)) {
    assert.doesNotMatch(m[1], /head_ref|pull_request|event\.number/, `concurrency group ${m[1]} would collide on merge_group`);
  }
});

test("the CI Required aggregator passes when every matrix leg passed", () => {
  const ci = read("ci.yml");
  const job = ci.slice(ci.indexOf("name: CI Required"));
  assert.match(job, /if: always\(\)/);
  assert.match(job, /test "\$RESULT" = "success"/);
});
