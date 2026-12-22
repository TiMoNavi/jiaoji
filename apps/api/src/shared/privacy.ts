import type { UiDirective } from "@jiaoji/schema";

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
