// Output. Human default, --json for tooling.

import { relative } from "path";
import { Graph, CycleResult, CycleGroup, CycleStep, isGuarded } from "./index";

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = useColor
  ? { red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m", dim: "\x1b[2m", bold: "\x1b[1m", reset: "\x1b[0m" }
  : { red: "", green: "", yellow: "", dim: "", bold: "", reset: "" };

export interface Section {
  label: string; // "Module" | "Provider"
  noun: string; // "module" | "provider" — used in fix hints
  graph: Graph;
  result: CycleResult;
}

function loc(p: string, line: number): string {
  const rel = relative(process.cwd(), p);
  const shown = rel.startsWith("..") ? p : rel; // absolute when it escapes cwd
  return `${c.dim}${shown}:${line}${c.reset}`;
}

function countLoops(sections: Section[]): { unguarded: number; guarded: number } {
  let unguarded = 0;
  let guarded = 0;
  for (const s of sections)
    for (const g of s.result.groups)
      for (const cyc of g.cycles) (isGuarded(cyc) ? guarded++ : unguarded++);
  return { unguarded, guarded };
}

function renderLoop(cycle: CycleStep[], noun: string): string[] {
  const out: string[] = [];
  const guarded = isGuarded(cycle);
  out.push("");
  out.push(
    guarded
      ? `    ${c.yellow}🟡 guarded by forwardRef — Nest resolves this, no crash${c.reset}`
      : `    ${c.red}${c.bold}🔴 unguarded — this crashes NestFactory.create${c.reset}`
  );
  const width = Math.max(...cycle.map((st) => st.name.length));
  cycle.forEach((st, i) => {
    const arrow = i === 0 ? "   " : " → ";
    const flag = st.forwardRefInto ? `  ${c.yellow}⚠ forwardRef${c.reset}` : "";
    out.push(`   ${arrow}${st.name.padEnd(width)}  ${loc(st.filePath, st.line)}${flag}`);
  });
  out.push(`    → ${cycle[0].name}`);
  if (!guarded) {
    out.push(`    ${c.dim}↳ fix: break one edge — wrap the lighter import in forwardRef(() => X), or extract shared code into a ${noun} both sides use${c.reset}`);
  }
  return out;
}

function renderSection(s: Section): string[] {
  const out: string[] = [];
  if (s.result.groups.length === 0) return out;
  out.push("");
  out.push(`${c.bold}${s.label} cycles${c.reset}`);
  for (const g of s.result.groups) {
    out.push("");
    out.push(`  ${c.bold}Tangle (${g.members.length} ${s.noun}s):${c.reset} ${g.members.join(", ")}`);
    for (const cycle of g.cycles) out.push(...renderLoop(cycle, s.noun));
    if (g.truncated > 0) {
      out.push(`    ${c.dim}(+${g.truncated} more loop${g.truncated === 1 ? "" : "s"} in this tangle)${c.reset}`);
    }
  }
  return out;
}

export function human(sections: Section[], target?: string): string {
  const out: string[] = [];
  const { unguarded, guarded } = countLoops(sections);
  const totalMuted = sections.reduce((n, s) => n + s.result.muted, 0);
  const scanned = sections.map((s) => `${s.graph.nodes.length} ${s.noun}s`).join(", ");

  if (unguarded + guarded === 0) {
    const scope = target ? ` touching "${target}"` : "";
    out.push(`${c.green}✔${c.reset} No circular dependencies${scope} found ${c.dim}(${scanned} scanned)${c.reset}`);
  } else if (unguarded > 0) {
    out.push(`${c.red}${c.bold}✖ ${unguarded} cycle${unguarded === 1 ? "" : "s"} will crash bootstrap${c.reset}` +
      (guarded > 0 ? `  ${c.dim}(+${guarded} guarded by forwardRef)${c.reset}` : ""));
    for (const s of sections) out.push(...renderSection(s));
  } else {
    out.push(`${c.yellow}⚠ ${guarded} circular ${guarded === 1 ? "dependency" : "dependencies"} present but resolved by forwardRef${c.reset} ${c.dim}(no crash — exit 0; use --strict to fail)${c.reset}`);
    for (const s of sections) out.push(...renderSection(s));
  }

  if (totalMuted > 0) {
    out.push("");
    out.push(`  ${c.dim}🔇 ${totalMuted} known cycle${totalMuted === 1 ? "" : "s"} muted by nest-cycle.json${c.reset}`);
  }
  for (const s of sections) {
    if (s.graph.unresolved > 0) {
      out.push(`  ${c.yellow}⚠ ${s.graph.unresolved} ${s.noun} import${s.graph.unresolved === 1 ? "" : "s"} couldn't be statically resolved${c.reset} ${c.dim}(dynamic/token — result may be incomplete)${c.reset}`);
    }
  }
  return out.join("\n");
}

function withVerdicts(g: CycleGroup) {
  return {
    members: g.members,
    unguardedLoops: g.cycles.filter((cyc) => !isGuarded(cyc)).length,
    guardedLoops: g.cycles.filter((cyc) => isGuarded(cyc)).length,
    cycles: g.cycles.map((cyc) => ({ guarded: isGuarded(cyc), steps: cyc })),
    truncated: g.truncated,
  };
}

export function json(sections: Section[]): string {
  const { unguarded, guarded } = countLoops(sections);
  const obj: Record<string, unknown> = {
    willCrash: unguarded > 0,
    unguardedLoops: unguarded,
    guardedLoops: guarded,
    mutedTotal: sections.reduce((n, s) => n + s.result.muted, 0),
  };
  for (const s of sections) {
    obj[s.noun + "s"] = {
      scanned: s.graph.nodes.length,
      unresolved: s.graph.unresolved,
      cyclic: s.result.groups.length > 0,
      muted: s.result.muted,
      groups: s.result.groups.map(withVerdicts),
    };
  }
  return JSON.stringify(obj, null, 2);
}
