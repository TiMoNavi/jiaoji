import {
  blockDefinition,
  type FieldAnswers,
  type MemberHome,
  type WindowPermission,
  type RecordField,
} from "@jiaoji/schema";
import type { WindowActivity } from "./view";

export interface Choices {
  nickname: boolean;
  avatar: boolean;
}
export type WindowInput = {
  event?: { title?: string; time?: string; phase?: string };
  self?: { nickname?: string; avatar?: string };
  records?: FieldAnswers[];
  theme?: { color: string; font: string; size: number };
};
type EventFields = Pick<MemberHome, "poster" | "current_phase" | "phases" | "phase_gap">;
const theme = { color: "#5430be", font: "system-ui", size: 16 };

export function publicFields(permissions: readonly WindowPermission[], home: EventFields) {
  const event: NonNullable<WindowInput["event"]> = {};
  const { title, starts_at, ends_at } = home.poster;
  if (permissions.includes("event.title")) event.title = title;
  if (permissions.includes("event.time") && (starts_at || ends_at))
    event.time = [starts_at, ends_at].filter(Boolean).join(" 至 ");
  if (permissions.includes("event.phase") && !home.phase_gap) {
    const phase = home.phases.find((row) => row.id === home.current_phase);
    if (phase?.label) event.phase = phase.label;
  }
  return event;
}

export function ownFields(
  permissions: readonly WindowPermission[],
  choices: Choices,
  person: WindowInput["self"],
) {
  const self: NonNullable<WindowInput["self"]> = {};
  if (choices.nickname && permissions.includes("self.nickname") && person?.nickname)
    self.nickname = person.nickname;
  if (choices.avatar && permissions.includes("self.avatar") && person?.avatar)
    self.avatar = person.avatar;
  return self;
}

function limitedValue(
  field: Pick<RecordField, "type"> & { choices?: readonly string[] },
  value: unknown,
) {
  if (field.type === "multiple")
    return Array.isArray(value) &&
      value.length <= 20 &&
      value.every((v) => field.choices?.includes(v))
      ? ([...value] as string[])
      : undefined;
  if (typeof value !== "string") return;
  if (field.type === "single") return field.choices?.includes(value) ? value : undefined;
  return value.length <= (field.type === "short" ? 120 : 500) ? value : undefined;
}

export function personalRows(item: WindowActivity) {
  const result: FieldAnswers[] = [];
  const fields = blockDefinition(item.kind).collection?.fields;
  if (!fields || typeof fields === "string") return result;
  let budget = 24000;
  for (const row of item.data.mine.slice(-20)) {
    if (row.mine !== true) continue;
    const own: FieldAnswers = {};
    for (const field of fields) {
      const value = limitedValue(field, row.values[field.id]);
      if (value !== undefined) own[field.id] = value;
    }
    budget -= JSON.stringify(own).length;
    if (budget < 0) break;
    if (Object.keys(own).length) result.push(own);
  }
  return result;
}

export function prepareInput(
  item: WindowActivity,
  choices: Choices,
  home?: EventFields,
  person?: WindowInput["self"],
): WindowInput {
  const permissions = blockDefinition(item.kind).external?.permissions ?? [];
  const input: WindowInput = {};
  const event = home && publicFields(permissions, home);
  const self = ownFields(permissions, choices, person);
  if (event && Object.keys(event).length) input.event = event;
  if (Object.keys(self).length) input.self = self;
  if (permissions.includes("records.read")) input.records = personalRows(item);
  if (permissions.includes("theme")) input.theme = { ...theme };
  return input;
}
