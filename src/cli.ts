#!/usr/bin/env node
import { existsSync, statSync } from "fs";
import { join } from "path";
import { Project } from "ts-morph";
import { buildGraph } from "./parse";
import { findCycleGroups, findModuleIdx } from "./index";
import { human, json } from "./report";

interface Args {
  project?: string;
  target?: string;
  json: boolean;
  runtime: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { json: false, runtime: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--json") a.json = true;
    else if (v === "--runtime") a.runtime = true;
    else if (v === "-h" || v === "--help") a.help = true;
    else if (v === "--project" || v === "-p") a.project = argv[++i];
    else if (!a.target) a.target = v; // positional = module name filter
  }
  return a;
}

const USAGE = `nest-cycle — Nest-aware static circular dependency detector

Usage:
  nest-cycle [ModuleName] [options]

  ModuleName          Only show cycles passing through this module (paste it
                      straight from Nest's error). Case-insensitive, partial ok.

Options:
  -p, --project <p>   Path to tsconfig.json or project dir (default: auto-detect
                      ./tsconfig.json, else scan ./ for *.ts).
  --json              Machine-readable output.
  --runtime           (not yet — v1 is static-only)
  -h, --help          This help.

Exit code: 0 = clean, 1 = cycle found, 2 = usage error.`;

function resolveProject(p?: string): Project {
  let tsconfig: string | undefined;
  if (p) {
    if (p.endsWith(".json") && existsSync(p)) tsconfig = p;
    else if (existsSync(join(p, "tsconfig.json"))) tsconfig = join(p, "tsconfig.json");
    else if (existsSync(p) && statSync(p).isDirectory()) return glob(p);
    else {
      process.stderr.write(`nest-cycle: path not found: ${p}\n`);
      process.exit(2);
    }
  } else if (existsSync("tsconfig.json")) {
    tsconfig = "tsconfig.json";
  }
  if (tsconfig) return new Project({ tsConfigFilePath: tsconfig });
  return glob(p ?? ".");
}

// Tiny spinner on stderr (stdout stays clean for --json). No-op when not a TTY.
function spinner(label: string): () => void {
  if (!process.stderr.isTTY) return () => {};
  const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  let i = 0;
  const t = setInterval(() => {
    process.stderr.write(`\r${frames[i++ % frames.length]} ${label}`);
  }, 80);
  return () => {
    clearInterval(t);
    process.stderr.write("\r\x1b[K"); // clear the line
  };
}

function glob(dir: string): Project {
  const proj = new Project({ compilerOptions: {} });
  proj.addSourceFilesAtPaths([
    join(dir, "**/*.ts"),
    "!" + join(dir, "**/node_modules/**"),
    "!" + join(dir, "**/*.d.ts"),
  ]);
  return proj;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(USAGE + "\n");
    return;
  }
  if (args.runtime) {
    process.stderr.write("nest-cycle: --runtime is not implemented yet (v1 is static-only).\n");
    process.exit(2);
  }

  const stop = spinner("scanning modules…");
  const project = resolveProject(args.project);
  const files = project.getSourceFiles().filter((f) => !f.getFilePath().includes("/node_modules/"));
  const graph = buildGraph(files);
  stop();

  if (args.target && findModuleIdx(graph.nodes, args.target) === -1) {
    process.stderr.write(`nest-cycle: module "${args.target}" not found among ${graph.nodes.length} scanned modules.\n`);
    process.exit(2);
  }

  const groups = findCycleGroups(graph, args.target);
  process.stdout.write((args.json ? json(graph, groups) : human(graph, groups, args.target)) + "\n");
  process.exit(groups.length > 0 ? 1 : 0);
}

main();
