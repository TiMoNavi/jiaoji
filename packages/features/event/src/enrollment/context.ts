import { api, ApiFailure } from "@jiaoji/api-client";
import {
  ContactChannel,
  RegistrationReusable,
  type RegistrationProfileFields,
} from "@jiaoji/schema";
import type { Participant } from "./data";

export type AdmissionContext = {
  account?: { id: string; display_name: string };
  contacts: ContactChannel[];
  current: RegistrationProfileFields;
  previous: RegistrationProfileFields;
};

export const withoutPrefill: AdmissionContext = { contacts: [], current: {}, previous: {} };
const deadline = () => AbortSignal.timeout(15_000);

async function self() {
  const person = await api<{ id: string; display_name: string }>(
    "/account/me",
    "GET",
    undefined,
    deadline(),
  );
  if (!person?.id || !person.display_name) throw new Error("暂时无法读取你的称呼，请重试。");
  return { id: person.id, display_name: person.display_name };
}

export async function verifyOwner(id?: string) {
  if (id && (await self()).id !== id)
    throw new ApiFailure("forbidden", "账号已切换，请重新打开这场活动。");
}

async function savedContacts() {
  const result = await api<{ items: unknown }>("/me/contacts", "GET", undefined, deadline());
  const parsed = ContactChannel.array().safeParse(result?.items);
  if (!parsed.success) throw new Error("暂时无法核对联系方式，请重试。");
  return parsed.data;
}

export async function registrationContext({
  eventId,
  code,
}: Participant): Promise<AdmissionContext> {
  const path = "/events/" + eventId + "/roster/form/mine/reusable";
  const account = await self();
  const [data, contacts] = await Promise.all([
    api<unknown>(path, "GET", undefined, deadline(), code),
    savedContacts(),
  ]);
  const parsed = RegistrationReusable.safeParse(data);
  if (!parsed.success) throw new Error("未能核对以前填过的资料，请重试或手动填写。");
  const { current, previous, user_id } = parsed.data;
  if (user_id !== account.id) throw new ApiFailure("forbidden", "账号已切换，请重新打开这场活动。");
  await verifyOwner(account.id);
  return { account, contacts, current, previous };
}

export async function refreshSelf(id: string) {
  const [account, contacts] = await Promise.all([self(), savedContacts()]);
  if (account.id !== id) throw new ApiFailure("forbidden", "账号已切换，请重新打开这场活动。");
  await verifyOwner(id);
  return { account, contacts };
}
