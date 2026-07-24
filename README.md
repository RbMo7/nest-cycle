# nest-cycle

> Nest-aware **static** circular-dependency detector — finds the exact `@Module` cycle **before** runtime and names it plainly.

[![npm](https://img.shields.io/npm/v/nest-cycle.svg)](https://www.npmjs.com/package/nest-cycle)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

## Why

NestJS circular dependencies are painful. When one occurs, Nest throws something like:

```
Nest cannot create the TokenModule instance.
The module at index [1] of the TokenModule "imports" array is undefined.
- A circular dependency between modules. Use forwardRef() to avoid it.
Scope [AppModule -> OtpModule]
```

`index [1] is undefined` sends you — and any AI assistant — hallucinating about
missing imports and undefined variables. Nest never plainly says *which two
modules form the loop*.

`madge` finds **import** cycles, but NestJS cycles live at the **DI level**, and
`forwardRef()` hides them from the import graph entirely. `nest-cycle` reads the
module graph the way Nest resolves it and draws the loop for you:

```
✖ 1 circular dependency group found

  Tangle (2 modules): OtpModule, TokenModule

    OtpModule    apps/rahat/src/otp/otp.module.ts:6
     → TokenModule  apps/rahat/src/token/token.module.ts:9
     → OtpModule
```

Every node is a clickable `file:line`. The `forwardRef`-masked edge is flagged.

## Install

```bash
npm i -D nest-cycle
# or run without installing:
npx nest-cycle
```

## Usage

```bash
nest-cycle                          # scan whole project (auto-detects ./tsconfig.json)
nest-cycle TestModule               # only cycles through TestModule (paste from Nest's error)
nest-cycle --project apps/api/tsconfig.app.json
nest-cycle --json                   # machine-readable output
nest-cycle --help
```

Add a CI gate:

```json
{ "scripts": { "cycle": "nest-cycle" } }
```

**Exit codes:** `0` clean · `1` cycle found · `2` usage error. Drops straight
into CI — a cycle fails the build.

### Options

| Option | Description |
| --- | --- |
| `[ModuleName]` | Only show cycles passing through this module. Case-insensitive, partial match. |
| `-p, --project <path>` | Path to a `tsconfig.json` or a project directory. Default: auto-detect `./tsconfig.json`, else scan `./` for `*.ts`. |
| `--json` | Machine-readable output for tooling/editors. |
| `--runtime` | Reserved (not yet — v1 is static-only). |
| `-h, --help` | Show help. |

## What it handles (v1 — module-level)

- Module-level cycles (`@Module({ imports })`).
- `forwardRef(() => X)` — unwrapped and **flagged** as the masked edge.
- Dynamic modules — `ConfigModule.forRoot()`, `TypeOrmModule.forFeature([...])`.
- Imports it can't read statically (spread / conditional / variable) are
  **counted and reported** — it never claims you're clean when it just couldn't see.

Under the hood: Tarjan (strongly-connected components) groups each tangle,
then a capped, shortest-first DFS enumerates the distinct loops inside it. So a
5-module knot reads as *one problem*, with the concrete loops listed under it.

## JSON output

```jsonc
{
  "modulesScanned": 20,
  "unresolvedImports": 0,
  "cyclic": true,
  "groups": [
    {
      "members": ["OtpModule", "TokenModule"],
      "cycles": [
        [
          { "name": "OtpModule",   "filePath": "…/otp.module.ts",   "line": 6, "forwardRefInto": false },
          { "name": "TokenModule", "filePath": "…/token.module.ts", "line": 9, "forwardRefInto": false }
        ]
      ],
      "truncated": 0
    }
  ]
}
```

`forwardRefInto` marks the step whose **outgoing** edge is a `forwardRef`.

## Roadmap

- **v1.1** — provider-level cycles (constructor `@Inject` / `forwardRef`); an
  accepted-cycle allowlist file for intentional `forwardRef` loops.
- **Later** — `--runtime` mode that reads the live Nest DI container.

## Development

```bash
npm install
npm run build     # tsc -> dist
npm test          # assert-based fixtures, no framework
```

## License

[MIT](./LICENSE) © RbMo7
