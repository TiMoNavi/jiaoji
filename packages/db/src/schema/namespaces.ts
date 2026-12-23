/** 每个服务一个 Postgres schema（13 第 6 节）。`shared` 放各服务都要用的事件表；枚举和扩展仍在 public。 */
import { pgSchema } from "drizzle-orm/pg-core";

export const identitySchema = pgSchema("identity");
export const profileSchema = pgSchema("profile");
export const eventSchema = pgSchema("event");
export const materialSchema = pgSchema("material");
export const contactSchema = pgSchema("contact");
export const agentSchema = pgSchema("agent");
export const sharedSchema = pgSchema("shared");
