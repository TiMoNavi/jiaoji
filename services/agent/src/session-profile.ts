import { Uuid } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { ProfileSelection } from "./interview-materials";
import type { Session } from "./session";

type Reader = Pick<Session, "store" | "profiles" | "id" | "userId">;

function denied(): never {
  throw new AppError("forbidden", "访谈所属活动或入场资格已变化，请重新打开画像");
}

async function proof(profiles: ProfileSelection | undefined, userId: string, eventId: string) {
  const unavailable = () => new AppError("unavailable", "暂时无法核对访谈所属活动，请稍后重试");
  if (!profiles) throw unavailable();
  const { event } = await profiles
    .interviewSelection({ user_id: userId, event_id: eventId })
    .catch(() => {
      throw unavailable();
    });
  if (
    !event ||
    event.id !== eventId ||
    typeof event.ended !== "boolean" ||
    !Uuid.safeParse(event.admission_id).success
  )
    denied();
  // 结束后可编辑自己的通用画像。本场材料仍由画像服务按结束状态裁剪。
  return { eventId: event.id, admissionId: event.admission_id };
}

export function interviewLink({ profiles, userId, expectedEventId }: Session) {
  if (expectedEventId) return proof(profiles, userId, expectedEventId);
}

export async function checkInterview(reader: Reader, admissionId: string) {
  const { store, id, userId, profiles } = reader;
  const current = await store.profileScope(id, userId);
  if (!current?.eventId || current.admissionId !== admissionId) denied();
  const verified = await proof(profiles, userId, current.eventId);
  if (verified.admissionId !== admissionId) denied();
}

export async function profileSession(session: Session) {
  const { store, id, userId, expectedEventId, profiles } = session;
  const link = await store.profileScope(id, userId);
  if (!link) throw new AppError("not_found", "找不到此对话");
  const { eventId, admissionId } = link;
  if (expectedEventId && eventId !== expectedEventId) denied();
  if (eventId || admissionId) {
    if (!eventId || !admissionId) denied();
    const verified = await proof(profiles, userId, eventId);
    if (verified.admissionId !== admissionId) denied();
  }
  const account = async () => {
    if ((await session.account()) !== userId) denied();
  };
  const access = async () => {
    await account();
    return { user_id: userId, event_id: eventId, module: "profile" as const, reviewable: true };
  };
  const recheck = admissionId
    ? async () => {
        await checkInterview(session, admissionId);
        await account();
      }
    : undefined;
  return { access, recheck, interviewAdmission: admissionId ?? undefined };
}
