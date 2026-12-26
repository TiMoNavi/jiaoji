import type { RegistrationAnswer, RegistrationQuestion } from "@jiaoji/schema";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const rosterSchema = pgSchema("roster");

// 每版独立追加。答案始终引用当时的题目和选项文字。
export const registrationForms = rosterSchema.table(
  "registration_forms",
  {
    eventId: uuid("event_id").notNull(),
    version: integer("version").notNull(),
    enabled: boolean("enabled").notNull(),
    questions: jsonb("questions").$type<RegistrationQuestion[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.version] }),
    check("registration_forms_version_check", sql`${table.version} > 0`),
  ],
);

export const registrationAnswers = rosterSchema.table(
  "registration_answers",
  {
    eventId: uuid("event_id").notNull(),
    userId: uuid("user_id").notNull(),
    version: integer("version").notNull(),
    answers: jsonb("answers").$type<RegistrationAnswer[]>().notNull(),
    // 草稿没有提交号。提交后只读，跨版本也不能复用同一提交号。
    submissionId: uuid("submission_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.userId, table.version] }),
    foreignKey({
      name: "registration_answers_form_fk",
      columns: [table.eventId, table.version],
      foreignColumns: [registrationForms.eventId, registrationForms.version],
    }),
    uniqueIndex("registration_answers_submission_idx").on(
      table.eventId,
      table.userId,
      table.submissionId,
    ),
    index("registration_answers_form_idx").on(table.eventId, table.version),
  ],
);
