import { ContactChannel, MAX_CONTACTS, MyHome, Handle, checkContactValue } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import {
  confirmPublication,
  homeRelease,
  type Publication,
  type ShareSource,
} from "../publication";
import type { ShareChoices } from "./options";

export type ShareContact = Pick<ContactChannel, "kind" | "value">;

export function shareContacts(items: unknown): ShareContact[] {
  const channels = ContactChannel.array().max(MAX_CONTACTS).parse(items);
  const result: ShareContact[] = [];
  for (const { audience, kind, value } of channels) {
    if (audience === "owner") continue;
    if (checkContactValue(kind, value)) throw new Error("请核对联系方式格式");
    if (!result.some((line) => line.kind === kind && line.value === value))
      result.push({ kind, value });
  }
  return result;
}

export function shareAddress(handle: string, origin: string) {
  const url = new URL("/p/" + Handle.parse(handle), origin);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
    throw new Error("主页地址无效");
  url.searchParams.set("view", "share");
  return url.href;
}

export function anonymousShare(search: string) {
  return new URLSearchParams(search).getAll("view").includes("share");
}

export async function readContacts(signal: AbortSignal) {
  const result = await api<{ items: unknown }>("/me/contacts", "GET", undefined, signal);
  return shareContacts(result.items);
}

async function owner(card: Publication, signal: AbortSignal) {
  const home = MyHome.parse(await api("/me", "GET", undefined, signal));
  const release = homeRelease(home);
  return release?.handle === card.profile.owner.handle &&
    release.updatedAt === card.profile.meta.updatedAt
    ? home.id
    : null;
}

export async function readDetails(source: ShareSource, choices: ShareChoices, signal: AbortSignal) {
  const card = await confirmPublication(source);
  if (!card || signal.aborted) return null;
  const user = await owner(card, signal);
  if (!user) return null;
  const contacts = choices.contacts ? await readContacts(signal) : [];
  const address = choices.qr
    ? shareAddress(card.profile.owner.handle, window.location.origin)
    : null;
  return { card, user, contacts, address, choices };
}
export type ShareDetails = NonNullable<Awaited<ReturnType<typeof readDetails>>>;

// 公开版的发布号没有覆盖联系方式变化，勾选时需一并核对账号及各条联系方式。
export async function currentDetails(initial: ShareDetails, signal: AbortSignal) {
  const current = await readDetails(initial.card, initial.choices, signal);
  return (
    !!current &&
    current.user === initial.user &&
    current.address === initial.address &&
    JSON.stringify(current.contacts) === JSON.stringify(initial.contacts)
  );
}
