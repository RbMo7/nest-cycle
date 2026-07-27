#!/usr/bin/env node
import { existsSync, statSync, readFileSync } from "fs";
import { join } from "path";
import { Project } from "ts-morph";
import { buildGraph, buildProviderGraph } from "./parse";
import { findCycleGroups, findModuleIdx, isGuarded } from "./index";
import { human, json, Section } from "./report";

interface Args {
  project?: string;
  target?: string;
  config?: string;
  json: boolean;
  runtime: boolean;
  strict: boolean;
  help: boolean;
  version: boolean;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { json: false, runtime: false, strict: false, help: false, version: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--json") a.json = true;
    else if (v === "--runtime") a.runtime = true;
    else if (v === "--strict") a.strict = true;
    else if (v === "-h" || v === "--help") a.help = true;
    else if (v === "-v" || v === "--version") a.version = true;
    else if (v === "--project" || v === "-p") a.project = argv[++i];
    else if (v === "--config" || v === "-c") a.config = argv[++i];
    else if (!a.target) a.target = v; // positional = module name filter
  }
  return a;
}

const USAGE = `nest-cycle — Nest-aware static circular dependency detector

Usage:
  nest-cycle [ModuleName] [options]

  ModuleName          Only show cycles passing through this module/provider
                      (paste it from Nest's error). Case-insensitive, partial ok.

Options:
  -p, --project <p>   Path to tsconfig.json or project dir (default: auto-detect
                      ./tsconfig.json, else scan ./ for *.ts).
  -c, --config <p>    Allowlist file (default: ./nest-cycle.json if present).
                      Shape: { "allow": [["AModule", "BModule"]] } — a loop whose
                      members are all inside one set is muted.
  --strict            Fail (exit 1) on forwardRef-guarded cycles too, not just
                      crash-causing (unguarded) ones.
  --json              Machine-readable output.
  --runtime           (not yet — v1 is static-only)
  -h, --help          This help.

Exit code: 0 = clean (or only forwardRef-guarded cycles), 1 = a cycle will
crash bootstrap (or any cycle under --strict), 2 = usage error.`;

// Load allowlist: array of name-sets allowed to cycle.
function loadAllow(configPath?: string): string[][] {
  const p = configPath ?? "nest-cycle.json";
  if (!existsSync(p)) return [];
  try {
    const j = JSON.parse(readFileSync(p, "utf8"));
    return Array.isArray(j.allow) ? j.allow : [];
  } catch {
    process.stderr.write(`nest-cycle: could not parse ${p}, ignoring allowlist.\n`);
    return [];
  }
}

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
  // skipFileDependencyResolution: we only read decorators syntactically — no
  // typechecker needed, big speedup on large monorepos.
  if (tsconfig) return new Project({ tsConfigFilePath: tsconfig, skipFileDependencyResolution: true });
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
  const proj = new Project({ compilerOptions: {}, skipFileDependencyResolution: true });
  proj.addSourceFilesAtPaths([
    join(dir, "**/*.ts"),
    "!" + join(dir, "**/node_modules/**"),
    "!" + join(dir, "**/*.d.ts"),
  ]);
  return proj;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (args.version) {
    // package.json ships alongside dist/ (files: ["dist"]) at the package root
    process.stdout.write((require("../package.json").version as string) + "\n");
    return;
  }
  if (args.help) {
    process.stdout.write(USAGE + "\n");
    return;
  }
  if (args.runtime) {
    process.stderr.write("nest-cycle: --runtime is not implemented yet (v1 is static-only).\n");
    process.exit(2);
  }

  const stop = spinner("scanning modules & providers…");
  let files;
  try {
    const project = resolveProject(args.project);
    files = project.getSourceFiles().filter((f) => !f.getFilePath().includes("/node_modules/"));
  } catch (e) {
    stop();
    process.stderr.write(`nest-cycle: couldn't load project (${(e as Error).message}).\n`);
    process.exit(2);
  }
  const moduleGraph = buildGraph(files);
  const providerGraph = buildProviderGraph(files);
  stop();

  if (
    args.target &&
    findModuleIdx(moduleGraph.nodes, args.target) === -1 &&
    findModuleIdx(providerGraph.nodes, args.target) === -1
  ) {
    process.stderr.write(
      `nest-cycle: "${args.target}" not found among ${moduleGraph.nodes.length} modules / ${providerGraph.nodes.length} providers.\n`
    );
    process.exit(2);
  }

  const allow = loadAllow(args.config);
  const opts = { target: args.target, allow };
  const sections: Section[] = [
    { label: "Module", noun: "module", graph: moduleGraph, result: findCycleGroups(moduleGraph, opts) },
    { label: "Provider", noun: "provider", graph: providerGraph, result: findCycleGroups(providerGraph, opts) },
  ];

  process.stdout.write((args.json ? json(sections) : human(sections, args.target)) + "\n");

  const anyUnguarded = sections.some((s) => s.result.groups.some((g) => g.cycles.some((cyc) => !isGuarded(cyc))));
  const anyCycle = sections.some((s) => s.result.groups.length > 0);
  process.exit((args.strict ? anyCycle : anyUnguarded) ? 1 : 0);
}

main();
