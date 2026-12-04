/** AetherScript: a small Pine-like language for custom indicators and strategies.
 * This file turns source text into a syntax tree. No eval: run.ts interprets the tree.
 *
 *   study("RSI dip", overlay = false)
 *   len = input(14, "Length")
 *   r = rsi(close, len)
 *   plot(r, "RSI", "#7e57c2")
 *   hline(30)
 *   plotshape(crossover(r, 30), "Buy", "below", "#22c55e")
 *
 * Statements end at a newline or ";". Comments start with //. Values are numbers,
 * strings, booleans or series (one value per bar). x[1] is the previous bar's x. */

export type Node =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "bool"; v: boolean }
  | { t: "id"; name: string; pos: number }
  | { t: "call"; name: string; args: Node[]; named: Record<string, Node>; pos: number }
  | { t: "index"; target: Node; offset: Node; pos: number }
  | { t: "unary"; op: "-" | "not"; arg: Node; pos: number }
  | { t: "bin"; op: string; left: Node; right: Node; pos: number }
  | { t: "ternary"; cond: Node; a: Node; b: Node; pos: number };

export type Stmt = { t: "assign"; name: string; expr: Node; pos: number } | { t: "expr"; expr: Node; pos: number };

export class ScriptError extends Error {
  constructor(
    message: string,
    public readonly pos: number
  ) {
    super(message);
  }
}

/** Line and column (1-based) of a character offset, for error messages. */
export function lineCol(src: string, pos: number): { line: number; col: number } {
  const before = src.slice(0, Math.max(0, pos));
  const line = before.split("\n").length;
  return { line, col: pos - before.lastIndexOf("\n") };
}

type Tok = { k: "num" | "str" | "id" | "op" | "nl" | "eof"; v: string; pos: number };

const OPS = [">=", "<=", "==", "!=", "+", "-", "*", "/", "%", ">", "<", "=", "(", ")", "[", "]", ",", "?", ":", ";"];

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  let depth = 0; // newlines inside brackets don't end a statement
  while (i < src.length) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "\n") {
      if (depth === 0) out.push({ k: "nl", v: "\n", pos: i });
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(src.slice(i))!;
      out.push({ k: "num", v: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== "\n") j++;
      if (src[j] !== c) throw new ScriptError("Unclosed string", i);
      out.push({ k: "str", v: src.slice(i + 1, j), pos: i });
      i = j + 1;
      continue;
    }
    if (c === "#" && /^#[0-9a-f]{6}/i.test(src.slice(i))) {
      out.push({ k: "str", v: src.slice(i, i + 7), pos: i });
      i += 7;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i))!;
      out.push({ k: "id", v: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new ScriptError(`Unexpected character "${c}"`, i);
    if (op === "(" || op === "[") depth++;
    if (op === ")" || op === "]") depth = Math.max(0, depth - 1);
    out.push({ k: op === ";" ? "nl" : "op", v: op, pos: i });
    i += op.length;
  }
  out.push({ k: "eof", v: "", pos: src.length });
  return out;
}

export function parse(src: string): Stmt[] {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const isOp = (v: string) => peek().k === "op" && peek().v === v;
  const isWord = (v: string) => peek().k === "id" && peek().v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new ScriptError(`Expected "${v}"`, peek().pos);
    return next();
  };

  function primary(): Node {
    const tk = next();
    if (tk.k === "num") return { t: "num", v: Number(tk.v) };
    if (tk.k === "str") return { t: "str", v: tk.v };
    if (tk.k === "op" && tk.v === "(") {
      const e = expr();
      expect(")");
      return e;
    }
    if (tk.k === "id") {
      if (tk.v === "true" || tk.v === "false") return { t: "bool", v: tk.v === "true" };
      if (isOp("(")) {
        next();
        const args: Node[] = [];
        const named: Record<string, Node> = {};
        while (!isOp(")")) {
          if (peek().k === "id" && toks[p + 1]?.k === "op" && toks[p + 1].v === "=") {
            const name = next().v;
            next();
            named[name] = expr();
          } else {
            if (Object.keys(named).length) throw new ScriptError("Positional argument after a named one", peek().pos);
            args.push(expr());
          }
          if (!isOp(",")) break;
          next();
        }
        expect(")");
        return { t: "call", name: tk.v, args, named, pos: tk.pos };
      }
      return { t: "id", name: tk.v, pos: tk.pos };
    }
    throw new ScriptError(tk.k === "eof" ? "Unexpected end of script" : `Unexpected "${tk.v}"`, tk.pos);
  }

  function postfix(): Node {
    let e = primary();
    while (isOp("[")) {
      const pos = next().pos;
      const offset = expr();
      expect("]");
      e = { t: "index", target: e, offset, pos };
    }
    return e;
  }

  function unary(): Node {
    if (isOp("-")) {
      const pos = next().pos;
      return { t: "unary", op: "-", arg: unary(), pos };
    }
    if (isOp("+")) {
      next();
      return unary();
    }
    return postfix();
  }

  const binary = (sub: () => Node, ops: string[], words = false) => (): Node => {
    let left = sub();
    while ((words ? peek().k === "id" : peek().k === "op") && ops.includes(peek().v)) {
      const tk = next();
      left = { t: "bin", op: tk.v, left, right: sub(), pos: tk.pos };
    }
    return left;
  };

  const mul = binary(unary, ["*", "/", "%"]);
  const add = binary(mul, ["+", "-"]);
  const cmp = binary(add, [">", "<", ">=", "<=", "==", "!="]);
  function not(): Node {
    if (isWord("not")) {
      const pos = next().pos;
      return { t: "unary", op: "not", arg: not(), pos };
    }
    return cmp();
  }
  const and = binary(not, ["and"], true);
  const or = binary(and, ["or"], true);

  function expr(): Node {
    const cond = or();
    if (!isOp("?")) return cond;
    const pos = next().pos;
    const a = expr();
    expect(":");
    return { t: "ternary", cond, a, b: expr(), pos };
  }

  const out: Stmt[] = [];
  while (peek().k !== "eof") {
    if (peek().k === "nl") {
      next();
      continue;
    }
    const start = peek();
    if (start.k === "id" && toks[p + 1]?.k === "op" && toks[p + 1].v === "=") {
      next();
      next();
      out.push({ t: "assign", name: start.v, expr: expr(), pos: start.pos });
    } else {
      out.push({ t: "expr", expr: expr(), pos: start.pos });
    }
    const end = peek();
    if (end.k !== "nl" && end.k !== "eof") throw new ScriptError(`Unexpected "${end.v}" — one statement per line`, end.pos);
  }
  return out;
}
