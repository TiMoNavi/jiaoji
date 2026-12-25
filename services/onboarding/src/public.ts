/** onboarding 的读写和内部接口。其他服务只经这里，不直接查它的表。 */
import type { Db } from "@jiaoji/db";
import type { InternalApi, ONBOARDING_INTERNAL } from "@jiaoji/schema";
import { redactContacts } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { onboardingProfiles } from "./db";

/** 初步资料：服务端持久化，换设备后仍能交给画像对话。写入前脱敏，联系方式不进 AI 上下文。 */
export function createOnboarding(db: Db) {
  return {
    async get(userId: string) {
      const [row] = await db
        .select()
        .from(onboardingProfiles)
        .where(eq(onboardingProfiles.userId, userId));
      return { profile: row?.data ?? null, updated_at: row?.updatedAt.toISOString() ?? null };
    },
    async save(
      userId: string,
      data: {
        name: string;
        role: string;
        skills: string[];
        interests: string[];
        material: string;
      },
      now: Date,
    ) {
      const redact = (value: string) => redactContacts(value).text;
      const safe = {
        name: redact(data.name),
        role: redact(data.role),
        skills: data.skills.map(redact),
        interests: data.interests.map(redact),
        material: redact(data.material),
      };
      await db
        .insert(onboardingProfiles)
        .values({ userId, data: safe, completedAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: onboardingProfiles.userId,
          set: { data: safe, completedAt: now, updatedAt: now },
        });
      return { profile: safe, updated_at: now.toISOString() };
    },
  };
}

export function createOnboardingApi(
  db: Db,
  clock = () => new Date(),
): InternalApi<typeof ONBOARDING_INTERNAL> {
  const onboarding = createOnboarding(db);
  return {
    onboarding: ({ user_id }) => onboarding.get(user_id),
    saveOnboarding: ({ user_id, data }) => onboarding.save(user_id, data, clock()),
  };
}

/** 注销时删掉这个人的初步资料 */
export async function eraseOnboarding(db: Pick<Db, "delete">, userId: string) {
  await db.delete(onboardingProfiles).where(eq(onboardingProfiles.userId, userId));
}
