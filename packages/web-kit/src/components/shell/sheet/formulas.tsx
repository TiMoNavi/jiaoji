"use client";

import { colIndex, type FNode, type Tok } from "./model";

function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m: RegExpExecArray | null;
    if ((m = /^\s+/.exec(rest))) {
      /* space */
    } else if ((m = /^#REF!/i.exec(rest))) out.push({ t: "referr" });
    else if ((m = /^"((?:[^"]|"")*)"/.exec(rest)))
      out.push({ t: "str", v: m[1].replace(/""/g, '"') });
    else if ((m = /^\$?([A-Za-z]{1,3})\$?(\d+)(?![A-Za-z0-9_(])/.exec(rest)))
      out.push({ t: "ref", r: +m[2] - 1, c: colIndex(m[1]) });
    else if ((m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest)))
      out.push({ t: "num", v: parseFloat(m[0]) });
    else if ((m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest)))
      out.push({ t: "id", v: m[0].toUpperCase() });
    else if ((m = /^(?:<=|>=|<>|[-+*/^&=<>%(),:])/.exec(rest))) out.push({ t: m[0] });
    else throw { err: "#NAME?" };
    i += m[0].length;
  }
  return out;
}

export const CMP = ["=", "<>", "<", ">", "<=", ">="];

function formulaCursor(source: string) {
  const tokens = tokenize(source);
  let offset = 0;
  const is = (type: string) => tokens[offset]?.t === type;
  const take = (type?: string) => {
    if (type && !is(type)) throw { err: "#NAME?" };
    return tokens[offset++];
  };
  const level = (next: () => FNode, operators: string[]) => () => {
    let node = next();
    while (tokens[offset] && operators.includes(tokens[offset].t)) {
      const op = take().t;
      node = { k: "bin", op, a: node, b: next() };
    }
    return node;
  };
  return { is, take, level, hasRemaining: () => offset < tokens.length };
}

type FormulaCursor = ReturnType<typeof formulaCursor>;

function readIdentifier(cursor: FormulaCursor, token: Tok, expression: () => FNode): FNode {
  const { is, take } = cursor;
  if (is("(")) {
    take();
    const args: FNode[] = [];
    if (!is(")")) {
      args.push(expression());
      while (is(",")) {
        take();
        args.push(expression());
      }
    }
    take(")");
    return { k: "fn", name: token.v as string, args };
  }
  if (token.v === "TRUE" || token.v === "FALSE") return { k: "lit", v: token.v === "TRUE" };
  return { k: "lit", v: { err: "#NAME?" } };
}

function readPrimary(cursor: FormulaCursor, expression: () => FNode): FNode {
  const { is, take } = cursor;
  const token = take();
  if (!token) throw { err: "#NAME?" };
  if (token.t === "num") return { k: "lit", v: token.v as number };
  if (token.t === "str") return { k: "lit", v: token.v as string };
  if (token.t === "referr") return { k: "lit", v: { err: "#REF!" } };
  if (token.t === "ref") {
    if (!is(":")) return { k: "ref", r: token.r!, c: token.c! };
    take();
    const b = take("ref");
    return {
      k: "range",
      r1: Math.min(token.r!, b.r!),
      c1: Math.min(token.c!, b.c!),
      r2: Math.max(token.r!, b.r!),
      c2: Math.max(token.c!, b.c!),
    };
  }
  if (token.t === "id") return readIdentifier(cursor, token, expression);
  if (token.t === "(") {
    const a = expression();
    take(")");
    return a;
  }
  throw { err: "#NAME?" };
}

export function parseFormula(input: string): FNode {
  const cursor = formulaCursor(input);
  const { level, is, take } = cursor;
  const postfix = () => {
    let literal = readPrimary(cursor, expression);
    while (is("%")) {
      take();
      literal = { k: "bin", op: "/", a: literal, b: { k: "lit", v: 100 } };
    }
    return literal;
  };
  const unary = (): FNode => {
    if (is("-") || is("+")) return { k: "un", op: take().t, a: unary() };
    return postfix();
  };
  const power = level(unary, ["^"]);
  const multiply = level(power, ["*", "/"]);
  const add = level(multiply, ["+", "-"]);
  const concat = level(add, ["&"]);
  const expression: () => FNode = level(concat, CMP);
  const tree = expression();
  if (cursor.hasRemaining()) throw { err: "#NAME?" };
  return tree;
}
