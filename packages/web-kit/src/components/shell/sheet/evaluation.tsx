"use client";

import { isErr, leadNum, type FNode, type Val } from "./model";
import { CMP, parseFormula } from "./formulas";

type Evaluate = (node: FNode) => Val | Val[];

type ReadCell = (row: number, column: number) => Val;

const scalar = (v: Val | Val[]): Val => {
  if (Array.isArray(v)) throw { err: "#VALUE!" };
  return v;
};

const num = (v: Val | Val[]): number => {
  const s = scalar(v);
  if (s === null) return 0;
  if (typeof s === "number") return s;
  if (typeof s === "boolean") return s ? 1 : 0;
  if (isErr(s)) throw s;
  const n = leadNum(s);
  if (n === null) throw { err: "#VALUE!" };
  return n;
};

const text = (v: Val | Val[]) => {
  const s = scalar(v);
  if (isErr(s)) throw s;
  return s === null ? "" : typeof s === "boolean" ? (s ? "TRUE" : "FALSE") : String(s);
};

const rank = (v: Val) => (typeof v === "number" ? 1 : typeof v === "string" ? 2 : 3);

const compare = (x: Val, y: Val) => {
  if (isErr(x)) throw x;
  if (isErr(y)) throw y;
  const blank = (o: Val) => (typeof o === "string" ? "" : typeof o === "boolean" ? false : 0);
  const a = x === null ? blank(y) : x;
  const b = y === null ? blank(x) : y;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === "string") return a.toLowerCase().localeCompare(String(b).toLowerCase());
  return Number(a) - Number(b);
};

function numbers(args: FNode[], evaluate: Evaluate) {
  const out: number[] = [];
  for (const a of args) {
    const v = evaluate(a);
    if (Array.isArray(v)) {
      for (const x of v) {
        if (isErr(x)) throw x;
        if (typeof x === "number") out.push(x);
      }
    } else if (a.k === "ref") {
      if (typeof v === "number") out.push(v);
    } else out.push(num(v));
  }
  return out;
}

function countValues(args: FNode[], any: boolean, evaluate: Evaluate) {
  let n = 0;
  for (const a of args) {
    let v: Val | Val[];
    try {
      v = evaluate(a);
    } catch {
      continue;
    }
    for (const x of Array.isArray(v) ? v : [v])
      if (any ? x !== null && x !== "" : typeof x === "number") n++;
  }
  return n;
}

function calculate(name: string, args: FNode[], evaluate: Evaluate): Val {
  const sum = (l: number[]) => l.reduce((s, x) => s + x, 0);
  switch (name) {
    case "SUM":
      return sum(numbers(args, evaluate));
    case "AVERAGE": {
      const l = numbers(args, evaluate);
      if (!l.length) throw { err: "#DIV/0!" };
      return sum(l) / l.length;
    }
    case "MIN":
    case "MAX": {
      const l = numbers(args, evaluate);
      return l.length ? (name === "MIN" ? Math.min(...l) : Math.max(...l)) : 0;
    }
    case "COUNT":
      return countValues(args, false, evaluate);
    case "COUNTA":
      return countValues(args, true, evaluate);
    default:
      return calculateSingle(name, args, evaluate);
  }
}

function calculateSingle(name: string, args: FNode[], evaluate: Evaluate): Val {
  switch (name) {
    case "ABS":
      if (args.length !== 1) throw { err: "#VALUE!" };
      return Math.abs(num(evaluate(args[0])));
    case "ROUND": {
      if (args.length < 1 || args.length > 2) throw { err: "#VALUE!" };
      const x = num(evaluate(args[0]));
      const f = 10 ** Math.trunc(args[1] ? num(evaluate(args[1])) : 0);
      return (Math.sign(x) * Math.round(Math.abs(x) * f * (1 + Number.EPSILON))) / f;
    }
    case "IF": {
      if (args.length < 2 || args.length > 3) throw { err: "#VALUE!" };
      const c = scalar(evaluate(args[0]));
      if (isErr(c)) throw c;
      if (typeof c === "string") throw { err: "#VALUE!" };
      const yes = typeof c === "boolean" ? c : !!c;
      const pick = yes ? args[1] : args[2];
      if (!pick) return yes ? 0 : false;
      const v = scalar(evaluate(pick));
      return v === null ? 0 : v;
    }
    default:
      throw { err: "#NAME?" };
  }
}

function binary(n: Extract<FNode, { k: "bin" }>, evaluate: Evaluate): Val {
  if (n.op === "&") return text(evaluate(n.a)) + text(evaluate(n.b));
  if (CMP.includes(n.op)) {
    const d = compare(scalar(evaluate(n.a)), scalar(evaluate(n.b)));
    return {
      "=": d === 0,
      "<>": d !== 0,
      "<": d < 0,
      ">": d > 0,
      "<=": d <= 0,
      ">=": d >= 0,
    }[n.op as "="]!;
  }
  const a = num(evaluate(n.a));
  const b = num(evaluate(n.b));
  if (n.op === "+") return a + b;
  if (n.op === "-") return a - b;
  if (n.op === "*") return a * b;
  if (n.op === "^") return a ** b;
  if (b === 0) throw { err: "#DIV/0!" };
  return a / b;
}

function readExpression(n: FNode, cell: ReadCell, evaluate: Evaluate): Val | Val[] {
  switch (n.k) {
    case "lit":
      if (isErr(n.v)) throw n.v;
      return n.v;
    case "ref": {
      const v = cell(n.r, n.c);
      if (isErr(v)) throw v;
      return v;
    }
    case "range": {
      if (n.r1 < 0 || n.c1 < 0) throw { err: "#REF!" };
      const out: Val[] = [];
      for (let r = n.r1; r <= n.r2; r++) for (let c = n.c1; c <= n.c2; c++) out.push(cell(r, c));
      return out;
    }
    case "un": {
      const x = num(evaluate(n.a));
      return n.op === "-" ? -x : x;
    }
    case "fn":
      return calculate(n.name, n.args, evaluate);
    case "bin":
      return binary(n, evaluate);
  }
}

function formulaValue(source: string, evaluate: Evaluate): Val {
  try {
    const v = scalar(evaluate(parseFormula(source)));
    if (typeof v === "number" && !Number.isFinite(v)) return { err: "#NUM!" };
    return v === null ? 0 : v;
  } catch (e) {
    return isErr(e) ? { err: e.err } : { err: "#NAME?" };
  }
}

export function makeEval(get: (r: number, c: number) => string) {
  const memo = new Map<number, Val>();
  const busy = new Set<number>();
  const cell = (r: number, c: number): Val => {
    if (r < 0 || c < 0 || c > 16383) return { err: "#REF!" };
    const key = r * 16384 + c;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    if (busy.has(key)) return { err: "#REF!" };
    const raw = get(r, c);
    let v: Val;
    if (raw.startsWith("=") && raw.length > 1) {
      busy.add(key);
      v = formulaValue(raw.slice(1), evaluate);
      busy.delete(key);
    } else if (!raw.trim()) v = null;
    else v = leadNum(raw) ?? raw;
    memo.set(key, v);
    return v;
  };
  const evaluate: Evaluate = (node) => readExpression(node, cell, evaluate);
  return cell;
}
