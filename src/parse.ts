// ts-morph parsing: source files -> graphs.
//  - buildGraph:         module-level cycles (@Module imports)
//  - buildProviderGraph: provider-level cycles (@Injectable constructor / @Inject),
//                        bounded to class-type injection in v0.2.0.

import {
  SourceFile,
  ClassDeclaration,
  Node,
  ObjectLiteralExpression,
  ArrayLiteralExpression,
  CallExpression,
  ArrowFunction,
} from "ts-morph";
import { Graph, ModuleNode, Edge } from "./index";

export function buildGraph(sourceFiles: SourceFile[]): Graph {
  const nodes: ModuleNode[] = [];
  let unresolved = 0;

  for (const sf of sourceFiles) {
    for (const cls of sf.getClasses()) {
      const dec = cls.getDecorator("Module");
      if (!dec) continue;

      const node: ModuleNode = {
        name: cls.getName() ?? "(anonymous)",
        filePath: sf.getFilePath(),
        line: cls.getStartLineNumber(),
        imports: [],
      };

      const importsArr = getImportsArray(cls);
      if (importsArr) {
        for (const el of importsArr.getElements()) {
          const edge = resolveImport(el);
          if (edge) node.imports.push(edge);
          else unresolved++;
        }
      }
      nodes.push(node);
    }
  }

  // Drop edges to modules we never saw (external libs can't cycle back into
  // your code through imports static analysis can't read).
  const known = new Set(nodes.map((n) => n.name));
  for (const n of nodes) n.imports = n.imports.filter((e) => known.has(e.to));

  return { nodes, unresolved };
}

function getImportsArray(cls: ClassDeclaration): ArrayLiteralExpression | undefined {
  const dec = cls.getDecorator("Module")!;
  const arg = dec.getArguments()[0];
  if (!arg || !Node.isObjectLiteralExpression(arg)) return undefined;
  const prop = (arg as ObjectLiteralExpression).getProperty("imports");
  if (!prop || !Node.isPropertyAssignment(prop)) return undefined;
  const init = prop.getInitializer();
  return init && Node.isArrayLiteralExpression(init) ? init : undefined;
}

// Resolve one import element to an edge, or null if not statically readable.
function resolveImport(el: Node, forwardRef = false): Edge | null {
  // Plain: AuthModule
  if (Node.isIdentifier(el)) {
    return { to: el.getText(), line: el.getStartLineNumber(), forwardRef, dynamic: false };
  }

  if (Node.isCallExpression(el)) {
    const call = el as CallExpression;
    const callee = call.getExpression();

    // forwardRef(() => AuthModule)
    if (Node.isIdentifier(callee) && callee.getText() === "forwardRef") {
      const fn = call.getArguments()[0];
      if (fn && Node.isArrowFunction(fn)) {
        const body = (fn as ArrowFunction).getBody();
        const inner = resolveImport(body, true);
        if (inner) return { ...inner, line: el.getStartLineNumber() };
      }
      return null;
    }

    // Dynamic: ConfigModule.forRoot() / TypeOrmModule.forFeature([...])
    if (Node.isPropertyAccessExpression(callee)) {
      const owner = callee.getExpression();
      if (Node.isIdentifier(owner)) {
        return {
          to: owner.getText(),
          line: el.getStartLineNumber(),
          forwardRef,
          dynamic: true,
        };
      }
    }
    return null;
  }

  // Spread, conditional, variable, etc. — can't read statically.
  return null;
}

// --- Provider-level (v0.2.0) ---------------------------------------------

// Provider graph: @Injectable classes, edges = injections. Bounded to
// class-type injection — constructor params by type, plus @Inject(ClassRef)
// / @Inject(forwardRef(() => X)) on constructor params or properties.
// String/symbol tokens are counted as unresolved, never guessed.
export function buildProviderGraph(sourceFiles: SourceFile[]): Graph {
  const nodes: ModuleNode[] = [];
  let unresolved = 0;

  for (const sf of sourceFiles) {
    for (const cls of sf.getClasses()) {
      if (!cls.getDecorator("Injectable")) continue;

      const node: ModuleNode = {
        name: cls.getName() ?? "(anonymous)",
        filePath: sf.getFilePath(),
        line: cls.getStartLineNumber(),
        imports: [],
      };

      // constructor injection
      const ctor = cls.getConstructors()[0];
      if (ctor) {
        for (const param of ctor.getParameters()) {
          // @Optional() deps don't crash on a cycle — Nest injects undefined. Skip the edge.
          if (param.getDecorator("Optional")) continue;

          const inject = param.getDecorator("Inject");
          if (inject) {
            const arg = inject.getArguments()[0];
            const edge = arg ? resolveImport(arg) : null;
            if (edge) node.imports.push({ ...edge, line: param.getStartLineNumber() });
            else unresolved++; // string/symbol token, or unreadable
            continue;
          }
          // plain typed param: constructor(private a: AService)
          const typeNode = param.getTypeNode();
          const name = typeNode && Node.isTypeReference(typeNode) ? typeNode.getTypeName().getText() : undefined;
          if (name) node.imports.push({ to: name, line: param.getStartLineNumber(), forwardRef: false, dynamic: false });
          // param with no class type annotation -> not a class-type injection, skip
        }
      }

      // property injection: @Inject(forwardRef(() => X)) private x: X;
      for (const prop of cls.getProperties()) {
        if (prop.getDecorator("Optional")) continue; // see above
        const inject = prop.getDecorator("Inject");
        if (!inject) continue;
        const arg = inject.getArguments()[0];
        const edge = arg ? resolveImport(arg) : null;
        if (edge) node.imports.push({ ...edge, line: prop.getStartLineNumber() });
        else unresolved++;
      }

      nodes.push(node);
    }
  }

  // keep only edges to providers we actually saw
  const known = new Set(nodes.map((n) => n.name));
  for (const n of nodes) n.imports = n.imports.filter((e) => known.has(e.to));

  return { nodes, unresolved };
}
