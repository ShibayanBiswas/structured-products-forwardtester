/**
 * Payoff formula engine. The product master writes each coupon as an Excel formula of the
 * underlying return, such as IF(Z>=-15%,MIN(100%,MAX(0%,Z-8%)),Z*1.1). This module parses
 * that text with Excel precedence, compiles it to a closure (no eval, no new Function) and
 * renders it as LaTeX.
 *
 * Supported: numbers, percent literals, Z, + − × ÷ ^, unary minus, comparisons
 * (= <> < > <= >=), IF, MIN, MAX, AND, OR, NOT, ABS, ROUND, TRUE, FALSE.
 * Precedence, high to low, as Excel: negation, %, ^, × ÷, + −, comparisons.
 */

export type Node =
  | { t: "num"; v: number; raw: string }
  | { t: "var" }
  | { t: "neg"; a: Node }
  | { t: "pct"; a: Node }
  | { t: "bin"; op: "+" | "-" | "*" | "/" | "^"; a: Node; b: Node }
  | { t: "cmp"; op: "=" | "<>" | "<" | ">" | "<=" | ">="; a: Node; b: Node }
  | { t: "call"; fn: Fn; args: Node[] };

type Fn = "IF" | "MIN" | "MAX" | "AND" | "OR" | "NOT" | "ABS" | "ROUND";
const ARITY: Record<Fn, [number, number]> = {
  IF: [2, 3],
  MIN: [1, 64],
  MAX: [1, 64],
  AND: [1, 64],
  OR: [1, 64],
  NOT: [1, 1],
  ABS: [1, 1],
  ROUND: [2, 2],
};

type Tok =
  | { k: "num"; v: number; raw: string }
  | { k: "id"; v: string }
  | { k: "op"; v: string }
  | { k: "("; v: "(" }
  | { k: ")"; v: ")" }
  | { k: ","; v: "," };

export class FormulaError extends Error {}

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new FormulaError(`Bad number at position ${i + 1}`);
      out.push({ k: "num", v: Number(m[0]), raw: m[0] });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i))!;
      out.push({ k: "id", v: m[0].toUpperCase() });
      i += m[0].length;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === ">=" || two === "<=" || two === "<>") {
      out.push({ k: "op", v: two });
      i += 2;
      continue;
    }
    if ("+-*/^%=<>".includes(c)) {
      out.push({ k: "op", v: c });
      i++;
      continue;
    }
    if (c === "(" || c === ")" || c === ",") {
      out.push({ k: c, v: c } as Tok);
      i++;
      continue;
    }
    if (c === ";") {
      out.push({ k: ",", v: "," });
      i++;
      continue;
    }
    throw new FormulaError(`Unexpected character "${c}" at position ${i + 1}`);
  }
  return out;
}

class Parser {
  private i = 0;
  constructor(private toks: Tok[]) {}

  parse(): Node {
    if (!this.toks.length) throw new FormulaError("Formula is empty");
    const n = this.comparison();
    if (this.i < this.toks.length) throw new FormulaError(`Unexpected "${this.toks[this.i]!.v}" after the end of the formula`);
    return n;
  }

  private peek(): Tok | undefined {
    return this.toks[this.i];
  }

  private isOp(...ops: string[]): string | null {
    const t = this.peek();
    return t && t.k === "op" && ops.includes(t.v) ? t.v : null;
  }

  private comparison(): Node {
    let a = this.additive();
    for (let op = this.isOp("=", "<>", "<", ">", "<=", ">="); op; op = this.isOp("=", "<>", "<", ">", "<=", ">=")) {
      this.i++;
      a = { t: "cmp", op: op as "=", a, b: this.additive() };
    }
    return a;
  }

  private additive(): Node {
    let a = this.multiplicative();
    for (let op = this.isOp("+", "-"); op; op = this.isOp("+", "-")) {
      this.i++;
      a = { t: "bin", op: op as "+", a, b: this.multiplicative() };
    }
    return a;
  }

  private multiplicative(): Node {
    let a = this.power();
    for (let op = this.isOp("*", "/"); op; op = this.isOp("*", "/")) {
      this.i++;
      a = { t: "bin", op: op as "*", a, b: this.power() };
    }
    return a;
  }

  private power(): Node {
    let a = this.percent();
    while (this.isOp("^")) {
      this.i++;
      a = { t: "bin", op: "^", a, b: this.percent() };
    }
    return a;
  }

  private percent(): Node {
    let a = this.unary();
    while (this.isOp("%")) {
      this.i++;
      a = { t: "pct", a };
    }
    return a;
  }

  private unary(): Node {
    const op = this.isOp("-", "+");
    if (op) {
      this.i++;
      const a = this.unary();
      return op === "-" ? { t: "neg", a } : a;
    }
    return this.primary();
  }

  private primary(): Node {
    const t = this.peek();
    if (!t) throw new FormulaError("Formula ends too early");
    if (t.k === "num") {
      this.i++;
      return { t: "num", v: t.v, raw: t.raw };
    }
    if (t.k === "(") {
      this.i++;
      const n = this.comparison();
      if (this.peek()?.k !== ")") throw new FormulaError("Missing closing bracket");
      this.i++;
      return n;
    }
    if (t.k === "id") {
      this.i++;
      if (t.v === "Z") return { t: "var" };
      if (t.v === "TRUE") return { t: "num", v: 1, raw: "TRUE" };
      if (t.v === "FALSE") return { t: "num", v: 0, raw: "FALSE" };
      if (this.peek()?.k !== "(") throw new FormulaError(`Unknown name ${t.v}, the underlying return is Z`);
      if (!(t.v in ARITY)) throw new FormulaError(`Function ${t.v} is not supported`);
      const fn = t.v as Fn;
      this.i++;
      const args: Node[] = [];
      if (this.peek()?.k !== ")") {
        for (;;) {
          args.push(this.comparison());
          if (this.peek()?.k === ",") {
            this.i++;
            continue;
          }
          break;
        }
      }
      if (this.peek()?.k !== ")") throw new FormulaError(`Missing closing bracket for ${fn}`);
      this.i++;
      const [lo, hi] = ARITY[fn];
      if (args.length < lo || args.length > hi) throw new FormulaError(`${fn} takes ${lo === hi ? lo : `${lo} to ${hi}`} arguments, got ${args.length}`);
      return { t: "call", fn, args };
    }
    throw new FormulaError(`Unexpected "${t.v}"`);
  }
}

const CELL_REF = /\$?\b([A-Z]{1,3})\$?(\d{1,7})\b(?!\s*\()/g;

/**
 * Canonical formula text: no leading =, upper case, and every reference to the underlying
 * return column replaced by Z. A reference to any other cell is an error, because the payoff
 * may depend on the underlying return only.
 */
export function normalizeFormula(raw: string, returnColumn?: string): string {
  let s = String(raw ?? "").trim();
  if (s.startsWith("=")) s = s.slice(1).trim();
  s = s.replace(/\s+/g, "");
  s = s.toUpperCase();
  s = s.replace(CELL_REF, (whole, col: string) => {
    if (returnColumn && col === returnColumn.toUpperCase()) return "Z";
    if (!returnColumn && col === "F") return "Z";
    throw new FormulaError(`The formula refers to ${whole.replace(/\$/g, "")}; only the underlying return (Z) may be used`);
  });
  return s;
}

export function parseFormula(text: string): Node {
  return new Parser(tokenize(text)).parse();
}

type Eval = (z: number) => number;

function compileNode(n: Node): Eval {
  switch (n.t) {
    case "num": {
      const v = n.v;
      return () => v;
    }
    case "var":
      return (z) => z;
    case "neg": {
      const a = compileNode(n.a);
      return (z) => -a(z);
    }
    case "pct": {
      const a = compileNode(n.a);
      return (z) => a(z) / 100;
    }
    case "bin": {
      const a = compileNode(n.a);
      const b = compileNode(n.b);
      switch (n.op) {
        case "+":
          return (z) => a(z) + b(z);
        case "-":
          return (z) => a(z) - b(z);
        case "*":
          return (z) => a(z) * b(z);
        case "/":
          return (z) => a(z) / b(z);
        case "^":
          return (z) => Math.pow(a(z), b(z));
      }
    }
    case "cmp": {
      const a = compileNode(n.a);
      const b = compileNode(n.b);
      switch (n.op) {
        case "=":
          return (z) => (a(z) === b(z) ? 1 : 0);
        case "<>":
          return (z) => (a(z) !== b(z) ? 1 : 0);
        case "<":
          return (z) => (a(z) < b(z) ? 1 : 0);
        case ">":
          return (z) => (a(z) > b(z) ? 1 : 0);
        case "<=":
          return (z) => (a(z) <= b(z) ? 1 : 0);
        case ">=":
          return (z) => (a(z) >= b(z) ? 1 : 0);
      }
    }
    case "call": {
      const args = n.args.map(compileNode);
      switch (n.fn) {
        case "IF": {
          const [c, t, f] = args;
          return f ? (z) => (c!(z) !== 0 ? t!(z) : f(z)) : (z) => (c!(z) !== 0 ? t!(z) : 0);
        }
        case "MIN":
          return (z) => {
            let m = Infinity;
            for (const g of args) m = Math.min(m, g(z));
            return m;
          };
        case "MAX":
          return (z) => {
            let m = -Infinity;
            for (const g of args) m = Math.max(m, g(z));
            return m;
          };
        case "AND":
          return (z) => (args.every((g) => g(z) !== 0) ? 1 : 0);
        case "OR":
          return (z) => (args.some((g) => g(z) !== 0) ? 1 : 0);
        case "NOT":
          return (z) => (args[0]!(z) === 0 ? 1 : 0);
        case "ABS":
          return (z) => Math.abs(args[0]!(z));
        case "ROUND":
          return (z) => {
            const d = Math.trunc(args[1]!(z));
            const f = 10 ** d;
            const v = args[0]!(z) * f;
            return (Math.sign(v) * Math.round(Math.abs(v) + 1e-9)) / f;
          };
      }
    }
  }
}

export type CompiledPayoff = { text: string; ast: Node; evaluate: Eval };

const memo = new Map<string, CompiledPayoff>();

/** Parse and compile, memoised by canonical text. Throws FormulaError on bad syntax. */
export function compilePayoff(text: string): CompiledPayoff {
  const canonical = normalizeFormula(text);
  const hit = memo.get(canonical);
  if (hit) return hit;
  const ast = parseFormula(canonical);
  const compiled = { text: canonical, ast, evaluate: compileNode(ast) };
  if (memo.size > 5000) memo.clear();
  memo.set(canonical, compiled);
  return compiled;
}

/** Checks a payoff gives a finite coupon over Z from −100% to +300%. Returns an error or null. */
export function checkPayoff(text: string): string | null {
  let c: CompiledPayoff;
  try {
    c = compilePayoff(text);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  for (let z = -1; z <= 3.0000001; z += 0.0025) {
    const v = c.evaluate(z);
    if (!Number.isFinite(v)) return `Coupon is not a finite number at an underlying return of ${(z * 100).toFixed(2)}%`;
  }
  return null;
}

// ---------- LaTeX ----------

const PREC: Record<string, number> = { cmp: 1, "+": 2, "-": 2, "*": 3, "/": 3, "^": 4, pct: 5, neg: 6 };

function prec(n: Node): number {
  if (n.t === "bin") return PREC[n.op]!;
  if (n.t === "cmp") return PREC.cmp!;
  if (n.t === "pct") return PREC.pct!;
  if (n.t === "neg") return PREC.neg!;
  return 9;
}

function wrap(n: Node, min: number, symbol: string): string {
  const s = tex(n, symbol);
  return prec(n) < min ? `\\left(${s}\\right)` : s;
}

function numTex(raw: string): string {
  const v = Number(raw);
  if (!Number.isFinite(v)) return raw;
  return raw.replace(/^0+(?=\d)/, "");
}

const CMP_TEX: Record<string, string> = { "=": "=", "<>": "\\neq", "<": "<", ">": ">", "<=": "\\leq", ">=": "\\geq" };

function cases(n: Node, symbol: string): string {
  const rows: string[] = [];
  let cur: Node = n;
  let first = true;
  while (cur.t === "call" && cur.fn === "IF") {
    const [c, t, f] = cur.args;
    rows.push(`${tex(t!, symbol)} & \\text{${first ? "if" : "else if"} } ${tex(c!, symbol)}`);
    first = false;
    cur = f ?? { t: "num", v: 0, raw: "0" };
  }
  rows.push(`${tex(cur, symbol)} & \\text{otherwise}`);
  return `\\begin{cases} ${rows.join(" \\\\ ")} \\end{cases}`;
}

export function tex(n: Node, symbol = "Z"): string {
  switch (n.t) {
    case "num":
      return n.raw === "TRUE" || n.raw === "FALSE" ? `\\text{${n.raw}}` : numTex(n.raw);
    case "var":
      return symbol;
    case "neg":
      return `-${wrap(n.a, PREC.neg!, symbol)}`;
    case "pct":
      return n.a.t === "num" ? `${numTex(n.a.raw)}\\%` : `${wrap(n.a, PREC.pct!, symbol)}\\%`;
    case "bin": {
      const p = PREC[n.op]!;
      if (n.op === "/") return `\\frac{${tex(n.a, symbol)}}{${tex(n.b, symbol)}}`;
      if (n.op === "^") return `${wrap(n.a, p + 1, symbol)}^{${tex(n.b, symbol)}}`;
      const sym = n.op === "*" ? " \\times " : ` ${n.op} `;
      return `${wrap(n.a, p, symbol)}${sym}${wrap(n.b, n.op === "-" ? p + 1 : p, symbol)}`;
    }
    case "cmp":
      return `${wrap(n.a, 2, symbol)} ${CMP_TEX[n.op]} ${wrap(n.b, 2, symbol)}`;
    case "call": {
      const a = n.args.map((x) => tex(x, symbol));
      switch (n.fn) {
        case "IF":
          return cases(n, symbol);
        case "MIN":
          return `\\min\\left(${a.join(",\\ ")}\\right)`;
        case "MAX":
          return `\\max\\left(${a.join(",\\ ")}\\right)`;
        case "AND":
          return a.join(" \\land ");
        case "OR":
          return a.join(" \\lor ");
        case "NOT":
          return `\\lnot\\left(${a[0]}\\right)`;
        case "ABS":
          return `\\left|${a[0]}\\right|`;
        case "ROUND":
          return `\\operatorname{round}\\left(${a[0]},\\ ${a[1]}\\right)`;
      }
    }
  }
}

/** LaTeX of a payoff formula, or null when it does not parse. */
export function payoffTex(text: string, symbol = "Z"): string | null {
  try {
    return tex(compilePayoff(text).ast, symbol);
  } catch {
    return null;
  }
}
