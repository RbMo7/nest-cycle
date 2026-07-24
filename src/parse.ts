// ts-morph parsing: source files -> module graph. v1 = module-level only
// (@Module imports). Provider-level (constructor forwardRef) is v1.1.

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
