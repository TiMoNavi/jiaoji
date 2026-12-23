import type { RedactionKind as RedactionKindSchema, UiDirective } from "@jiaoji/schema";
import type { z } from "zod";

type Item = Extract<UiDirective, { tool: "ui.save_contact_prompt" }>["args"]["items"][number];
const contacts =
  /(?<email>[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d-]+(?:\.[a-z\d-]+)+)|(?<phone>(?<!\d)(?:\+?86[ -]?)?1[3-9]\d(?:[ -]?\d){8}(?!\d))|(?<wechat>(?:微信(?:号)?|we(?:chat|ixin)|vx)[：:\s]+[a-z\d_-]{3,})/giu;

export function redactContacts(input: string) {
  const items: Item[] = [];
  const text = input.replace(contacts, (...args: unknown[]) => {
    const groups = args.at(-1) as Record<Item["kind"], string | undefined>;
    const kind = groups.email ? "email" : groups.phone ? "phone" : "wechat";
    const placeholder = `[CONTACT_${kind.toUpperCase()}_${items.length + 1}]`;
    items.push({ kind, placeholder });
    return placeholder;
  });
  return { text, items };
}

/** 材料里要遮蔽的联系方式和证件号；送进模型前也走这里 */
export type RedactionKind = z.infer<typeof RedactionKindSchema>;

export const redactionLabels: Record<RedactionKind, string> = {
  id_card: "身份证号",
  phone: "手机号",
  email: "邮箱",
  wechat: "微信号",
};

const patterns: [RedactionKind, RegExp][] = [
  [
    "id_card",
    /(?<!\d)[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?![\dXx])/gu,
  ],
  ["email", /[\w.%+-]+(?:@|&#64;|&commat;)[\w.-]+\.[a-z]{2,}/giu],
  ["phone", /(?<!\d)(?:\+?86[ -]?)?1[3-9]\d(?:[ -]?\d){8}(?!\d)/gu],
  ["wechat", /(?<=(?:微信(?:号)?|wechat|weixin|vx)[：:\s]+)[a-z][\w-]{3,31}/giu],
];

export function redactMaterial(
  text: string,
  replace: (kind: RedactionKind, value: string) => string = (kind) => `[${redactionLabels[kind]}]`,
) {
  for (const [kind, pattern] of patterns) {
    text = text.replace(pattern, (value) => replace(kind, value));
  }
  return text;
}
