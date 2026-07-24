// Assert-based fixtures. Run: npm test. No framework on purpose.
import assert from "assert";
import { join } from "path";
import { Project } from "ts-morph";
import { buildGraph } from "../src/parse";
import { findCycleGroups } from "../src/index";

function analyze(fixture: string, target?: string) {
  const proj = new Project({ compilerOptions: {} });
  proj.addSourceFilesAtPaths(join(__dirname, "fixtures", fixture, "**/*.ts"));
  const graph = buildGraph(proj.getSourceFiles());
  return { graph, groups: findCycleGroups(graph, target) };
}

// clean: no cycle
{
  const { groups } = analyze("clean");
  assert.equal(groups.length, 0, "clean should have no cycles");
}

// loop2: A <-> B
{
  const { groups } = analyze("loop2");
  assert.equal(groups.length, 1, "loop2 one group");
  assert.deepEqual(groups[0].members, ["AModule", "BModule"]);
  assert.equal(groups[0].cycles.length, 1, "loop2 one loop");
}

// forwardref: cycle detected AND the forwardRef edge is flagged
{
  const { groups } = analyze("forwardref");
  assert.equal(groups.length, 1, "forwardref one group");
  const cycle = groups[0].cycles[0];
  const aStep = cycle.find((s) => s.name === "AModule");
  assert.ok(aStep?.forwardRefInto, "forwardRef edge out of AModule flagged");
}

// tangle3: one tangle of 3, two distinct loops (A->B->C->A and A->C->A)
{
  const { groups } = analyze("tangle3");
  assert.equal(groups.length, 1, "tangle3 one group");
  assert.equal(groups[0].members.length, 3, "3 members");
  assert.equal(groups[0].cycles.length, 2, "two loops");
}

// unresolved: spread import counted, no false cycle
{
  const { graph, groups } = analyze("unresolved");
  assert.equal(groups.length, 0, "unresolved no cycle");
  assert.equal(graph.unresolved, 1, "one unresolved import");
}

// selfloop: module imports itself
{
  const { groups } = analyze("selfloop");
  assert.equal(groups.length, 1, "selfloop one group");
  assert.equal(groups[0].cycles[0].length, 1, "self loop length 1");
}

// targeted: filtering tangle3 by BModule keeps only the loop through B
{
  const { groups } = analyze("tangle3", "BModule");
  assert.equal(groups.length, 1);
  assert.equal(groups[0].cycles.length, 1, "only the loop through B");
  assert.ok(groups[0].cycles[0].some((s) => s.name === "BModule"));
}

console.log("all tests passed");
