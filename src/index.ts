// Core types + cycle detection. No ts-morph here — pure graph, easy to test.

export interface Edge {
  to: string; // target module class name
  line: number; // line of the import element
  forwardRef: boolean;
  dynamic: boolean; // came from X.forRoot() / .forFeature() etc.
}

export interface ModuleNode {
  name: string;
  filePath: string;
  line: number; // line the @Module class is declared
  imports: Edge[];
}

export interface Graph {
  nodes: ModuleNode[];
  unresolved: number; // imports we couldn't statically read (spread/conditional/var)
}

export interface CycleStep {
  name: string;
  filePath: string;
  line: number;
  forwardRefInto: boolean; // the edge that LEAVES this step is a forwardRef
}

export interface CycleGroup {
  members: string[]; // every module in the strongly-connected tangle
  cycles: CycleStep[][]; // distinct elementary loops, shortest first, capped
  truncated: number; // how many extra loops were hidden by the cap
}

const DISPLAY_CAP = 10; // loops shown per tangle
const COLLECT_CEIL = 2000; // ponytail: hard stop so a fully-tangled cluster can't blow up; raise or swap to Johnson's if it ever bites

// Tarjan strongly-connected components. Groups the tangle; ~1 SCC per knot.
function tarjan(adj: number[][]): number[][] {
  const n = adj.length;
  const index = new Array(n).fill(-1);
  const low = new Array(n).fill(0);
  const onStack = new Array(n).fill(false);
  const stack: number[] = [];
  const out: number[][] = [];
  let counter = 0;

  // iterative to survive deep graphs without stack overflow
  for (let start = 0; start < n; start++) {
    if (index[start] !== -1) continue;
    const work: Array<[number, number]> = [[start, 0]];
    while (work.length) {
      const frame = work[work.length - 1];
      const [v, pi] = frame;
      if (pi === 0) {
        index[v] = low[v] = counter++;
        stack.push(v);
        onStack[v] = true;
      }
      let recursed = false;
      for (let i = pi; i < adj[v].length; i++) {
        const w = adj[v][i];
        if (index[w] === -1) {
          frame[1] = i + 1;
          work.push([w, 0]);
          recursed = true;
          break;
        } else if (onStack[w]) {
          low[v] = Math.min(low[v], index[w]);
        }
      }
      if (recursed) continue;
      if (low[v] === index[v]) {
        const comp: number[] = [];
        let w: number;
        do {
          w = stack.pop()!;
          onStack[w] = false;
          comp.push(w);
        } while (w !== v);
        out.push(comp);
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1][0];
        low[parent] = Math.min(low[parent], low[v]);
      }
    }
  }
  return out;
}

// Enumerate elementary cycles within one SCC. Canonical (start = min index in
// the loop) so rotations aren't emitted twice. Capped.
function cyclesInScc(scc: number[], adj: number[][]): number[][] {
  const inScc = new Set(scc);
  const found: number[][] = [];
  const sorted = [...scc].sort((a, b) => a - b);
  for (const start of sorted) {
    const path = [start];
    const onPath = new Set([start]);
    const dfs = (v: number): void => {
      if (found.length >= COLLECT_CEIL) return;
      for (const w of adj[v]) {
        if (!inScc.has(w)) continue;
        if (w === start) {
          found.push([...path]);
        } else if (w > start && !onPath.has(w)) {
          path.push(w);
          onPath.add(w);
          dfs(w);
          path.pop();
          onPath.delete(w);
        }
      }
    };
    dfs(start);
  }
  return found;
}

export interface CycleResult {
  groups: CycleGroup[];
  muted: number; // loops silenced by the allowlist
}

export interface FindOpts {
  target?: string; // keep only loops touching this node
  allow?: string[][]; // each inner array = a set of names allowed to cycle
}

// A loop is muted when every node in it belongs to one allow-set.
function isMuted(cycle: CycleStep[], allow: string[][]): boolean {
  const names = cycle.map((s) => s.name);
  return allow.some((set) => names.every((n) => set.includes(n)));
}

// A loop is "guarded" when at least one edge is a forwardRef — Nest resolves it
// at bootstrap, so it doesn't crash. Zero forwardRef edges = "unguarded" = the
// loop that actually blows up NestFactory.create.
export function isGuarded(cycle: CycleStep[]): boolean {
  return cycle.some((s) => s.forwardRefInto);
}

/**
 * Find every circular-dependency group in the graph. Works on any node list
 * shaped as { name, imports } — module graph or provider graph.
 */
export function findCycleGroups(graph: Graph, opts: FindOpts = {}): CycleResult {
  const nodes = graph.nodes;
  const idx = new Map(nodes.map((n, i) => [n.name, i]));
  const adj: number[][] = nodes.map((n) =>
    n.imports.map((e) => idx.get(e.to)).filter((i): i is number => i !== undefined)
  );

  const targetIdx = opts.target ? findModuleIdx(nodes, opts.target) : -1;
  const allow = opts.allow ?? [];

  const groups: CycleGroup[] = [];
  let muted = 0;
  for (const scc of tarjan(adj)) {
    const hasSelfLoop = scc.length === 1 && adj[scc[0]].includes(scc[0]);
    if (scc.length < 2 && !hasSelfLoop) continue;

    let loops = cyclesInScc(scc, adj);
    if (loops.length === 0) continue;

    if (targetIdx !== -1) loops = loops.filter((c) => c.includes(targetIdx));
    if (loops.length === 0) continue;

    loops.sort((a, b) => a.length - b.length);
    let steps = loops.map((c) => toSteps(c, nodes));

    if (allow.length) {
      const kept = steps.filter((s) => !isMuted(s, allow));
      muted += steps.length - kept.length;
      steps = kept;
    }
    if (steps.length === 0) continue;

    const shown = steps.slice(0, DISPLAY_CAP);
    groups.push({
      members: scc.map((i) => nodes[i].name).sort(),
      cycles: shown,
      truncated: steps.length - shown.length,
    });
  }
  return { groups, muted };
}

// Match a user-typed module name to an index: exact (case-insensitive) first,
// then partial. Returns -1 if nothing matches.
export function findModuleIdx(nodes: ModuleNode[], name: string): number {
  const lower = name.toLowerCase();
  let exact = nodes.findIndex((n) => n.name.toLowerCase() === lower);
  if (exact !== -1) return exact;
  return nodes.findIndex((n) => n.name.toLowerCase().includes(lower));
}

function toSteps(cycle: number[], nodes: ModuleNode[]): CycleStep[] {
  return cycle.map((ni, k) => {
    const next = nodes[cycle[(k + 1) % cycle.length]];
    const edge = nodes[ni].imports.find((e) => e.to === next.name);
    return {
      name: nodes[ni].name,
      filePath: nodes[ni].filePath,
      line: nodes[ni].line,
      forwardRefInto: !!edge?.forwardRef,
    };
  });
}
