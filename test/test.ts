// Assert-based fixtures. Run: npm test. No framework on purpose.
import assert from "assert";
import { join } from "path";
import { Project } from "ts-morph";
import { buildGraph, buildProviderGraph } from "../src/parse";
import { findCycleGroups, FindOpts, isGuarded } from "../src/index";

function project(fixture: string): Project {
  const proj = new Project({ compilerOptions: {} });
  proj.addSourceFilesAtPaths(join(__dirname, "fixtures", fixture, "**/*.ts"));
  return proj;
}

function modules(fixture: string, opts?: FindOpts) {
  const graph = buildGraph(project(fixture).getSourceFiles());
  return { graph, ...findCycleGroups(graph, opts) };
}

function providers(fixture: string, opts?: FindOpts) {
  const graph = buildProviderGraph(project(fixture).getSourceFiles());
  return { graph, ...findCycleGroups(graph, opts) };
}

// --- module-level -------------------------------------------------------
{
  const { groups } = modules("clean");
  assert.equal(groups.length, 0, "clean: no cycles");
}
{
  const { groups } = modules("loop2");
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].members, ["AModule", "BModule"]);
  assert.equal(groups[0].cycles.length, 1);
}
{
  const { groups } = modules("forwardref");
  assert.equal(groups.length, 1);
  const aStep = groups[0].cycles[0].find((s) => s.name === "AModule");
  assert.ok(aStep?.forwardRefInto, "forwardRef edge flagged");
}
{
  const { groups } = modules("tangle3");
  assert.equal(groups.length, 1);
  assert.equal(groups[0].members.length, 3);
  assert.equal(groups[0].cycles.length, 2);
}
{
  const { graph, groups } = modules("unresolved");
  assert.equal(groups.length, 0);
  assert.equal(graph.unresolved, 1);
}
{
  const { groups } = modules("selfloop");
  assert.equal(groups.length, 1);
  assert.equal(groups[0].cycles[0].length, 1);
}
{
  const { groups } = modules("tangle3", { target: "BModule" });
  assert.equal(groups[0].cycles.length, 1, "only the loop through B");
}

// --- allowlist ----------------------------------------------------------
{
  const { groups, muted } = modules("loop2", { allow: [["AModule", "BModule"]] });
  assert.equal(groups.length, 0, "allowed cycle produces no groups");
  assert.equal(muted, 1, "one loop muted");
}
{
  // allow-set that doesn't cover the loop -> not muted
  const { groups, muted } = modules("loop2", { allow: [["AModule", "OtherModule"]] });
  assert.equal(groups.length, 1);
  assert.equal(muted, 0);
}

// --- provider-level (v0.2.0) -------------------------------------------
{
  const { groups } = providers("provider2");
  assert.equal(groups.length, 1, "provider constructor cycle");
  assert.deepEqual(groups[0].members, ["AService", "BService"]);
}
{
  const { groups } = providers("provider_fwd");
  assert.equal(groups.length, 1);
  const bStep = groups[0].cycles[0].find((s) => s.name === "BService");
  assert.ok(bStep?.forwardRefInto, "provider forwardRef edge flagged");
}
{
  const { graph, groups } = providers("provider_token");
  assert.equal(groups.length, 0, "string-token injection is not a false cycle");
  assert.equal(graph.unresolved, 1, "string token counted unresolved");
}

// --- @Optional() (v0.2.3) ----------------------------------------------
{
  // @Optional() breaks the crash — Nest injects undefined. Not a real cycle.
  const { groups, graph } = providers("provider_optional");
  assert.equal(groups.length, 0, "@Optional() dep is not a crashing cycle");
  assert.equal(graph.unresolved, 0, "@Optional() skip is not counted unresolved");
}

// --- guarded vs unguarded (v0.2.1) -------------------------------------
{
  // forwardRef on an edge -> guarded (Nest resolves, no crash)
  const { groups } = modules("forwardref");
  assert.ok(isGuarded(groups[0].cycles[0]), "forwardRef module loop is guarded");
}
{
  // no forwardRef anywhere -> unguarded (crashes bootstrap)
  const { groups } = modules("loop2");
  assert.ok(!isGuarded(groups[0].cycles[0]), "plain module loop is unguarded");
}
{
  const { groups } = providers("provider_fwd");
  assert.ok(isGuarded(groups[0].cycles[0]), "provider forwardRef loop is guarded");
}
{
  const { groups } = providers("provider2");
  assert.ok(!isGuarded(groups[0].cycles[0]), "provider constructor loop is unguarded");
}

console.log("all tests passed");
