// Output. Human default, --json for tooling.

import { relative } from "path";
import { Graph, CycleGroup } from "./index";

const c = process.stdout.isTTY
  ? { red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m", dim: "\x1b[2m", bold: "\x1b[1m", reset: "\x1b[0m" }
  : { red: "", green: "", yellow: "", dim: "", bold: "", reset: "" };

export function human(graph: Graph, groups: CycleGroup[], target?: string): string {
  const out: string[] = [];
  const loc = (p: string, line: number) => `${c.dim}${relative(process.cwd(), p)}:${line}${c.reset}`;

  if (groups.length === 0) {
    const scope = target ? ` touching "${target}"` : "";
    out.push(`${c.green}✔${c.reset} No circular dependencies${scope} found ${c.dim}(${graph.nodes.length} modules scanned)${c.reset}`);
  } else {
    const n = groups.length;
    out.push(`${c.red}${c.bold}✖ ${n} circular dependency ${n === 1 ? "group" : "groups"} found${c.reset}`);
    for (const g of groups) {
      out.push("");
      out.push(`  ${c.bold}Tangle (${g.members.length} modules):${c.reset} ${g.members.join(", ")}`);
      for (const cycle of g.cycles) {
        out.push("");
        const width = Math.max(...cycle.map((s) => s.name.length));
        cycle.forEach((s, i) => {
          const arrow = i === 0 ? "   " : " → ";
          const flag = s.forwardRefInto ? `  ${c.yellow}⚠ forwardRef${c.reset}` : "";
          out.push(`   ${arrow}${s.name.padEnd(width)}  ${loc(s.filePath, s.line)}${flag}`);
        });
        // close the loop back to the first module
        out.push(`    → ${cycle[0].name}`);
      }
      if (g.truncated > 0) {
        out.push(`    ${c.dim}(+${g.truncated} more loop${g.truncated === 1 ? "" : "s"} in this tangle)${c.reset}`);
      }
    }
  }

  if (graph.unresolved > 0) {
    out.push("");
    out.push(`  ${c.yellow}⚠ ${graph.unresolved} import${graph.unresolved === 1 ? "" : "s"} couldn't be statically resolved${c.reset} ${c.dim}(spread/conditional/variable — result may be incomplete)${c.reset}`);
  }
  return out.join("\n");
}

export function json(graph: Graph, groups: CycleGroup[]): string {
  return JSON.stringify(
    {
      modulesScanned: graph.nodes.length,
      unresolvedImports: graph.unresolved,
      cyclic: groups.length > 0,
      groups,
    },
    null,
    2
  );
}
