import type { RegistrationForm } from "@jiaoji/schema";
import type { FormReader, FormPrefill, SubmitContext } from "../../src/forms";

export const eventId = "33333333-1111-4333-8333-000000000001";
export const otherEvent = "33333333-1111-4333-8333-000000000002";
export const owner: FormReader = {
  event_id: eventId,
  user_id: "33333333-1111-4333-8333-000000000011",
  role: null,
};
export const manager: FormReader = {
  event_id: eventId,
  user_id: "33333333-1111-4333-8333-000000000012",
  role: "organizer",
};
export const member: FormReader = {
  event_id: eventId,
  user_id: "33333333-1111-4333-8333-000000000013",
  role: "member",
};
export const options = [
  { id: "blue", label: "蓝色" },
  { id: "gold", label: "金色" },
];
export const text = {
  id: "group",
  label: "工作坊名称",
  kind: "short_text",
  active: true,
  required: true,
} as const;
export const single = {
  id: "ticket",
  label: "胸牌颜色",
  kind: "single_choice",
  active: true,
  required: true,
  options,
} as const;
export const many = {
  id: "paper",
  label: "需要哪些颜色的卡纸",
  kind: "multiple_choice",
  active: true,
  required: true,
  options,
} as const;
export const form: RegistrationForm = {
  event_id: eventId,
  version: 1,
  enabled: true,
  questions: [text, single, many],
};
export const writing = { question_id: "group", value: "纸桥工坊" };
export const badge = { question_id: "ticket", value: "gold" };
export const paper = { question_id: "paper", value: ["gold", "blue"] };
export const answers = [writing, badge, paper];
export const submission = {
  submission_id: "33333333-1111-4333-8333-000000000101",
  version: 1,
  answers,
};
export const secondId = "33333333-1111-4333-8333-000000000102";
export const prefill: FormPrefill = {
  event_id: eventId,
  version: 1,
  status: "claimed",
  claimed_by: owner.user_id,
  suggestions: [writing],
};
export const empty: SubmitContext = { existing: [], prefill: null };
