/** onboarding 服务自己的表。改完跑 `pnpm db:generate onboarding` 生成本服务的迁移。 */
import { jsonb, pgSchema, timestamp, uuid } from "drizzle-orm/pg-core";

/** 本服务的 Postgres schema；数据库账号只能碰它和 shared */
export const onboardingSchema = pgSchema("onboarding");

/** 用户注册登录后填写的初步资料，供登录分流和画像对话复用。 */
export const onboardingProfiles = onboardingSchema.table("onboarding_profiles", {
  userId: uuid("user_id").primaryKey(),
  data: jsonb("data")
    .$type<{
      name: string;
      role: string;
      skills: string[];
      interests: string[];
      material: string;
    }>()
    .notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
