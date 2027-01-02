import {
  findBlock,
  widgetIds,
  originalWidgetId,
  type ActivityHomeModule,
  type ActivityHomeSession,
  type MemberHome,
  type MemberHomeSlot,
  type PhaseGuide,
  type WidgetEntry,
} from "@jiaoji/schema";
import { entrances } from "../generated/extensions/entrances";
import type { HomeData } from "./sources";

type Selection = { data: HomeData; session: ActivityHomeSession | null };
export type Prompt = PhaseGuide["button"];
export type State = {
  visible?: ActivityHomeModule;
  detail?: string;
  button?: string;
  done?: boolean;
  measureLast?: boolean;
  priority?: number;
  via?: PhaseGuide["via"];
  readOnly?: boolean;
  canPost?: boolean;
  blockedBy?: Prompt;
};
export type HomeSlot = {
  value: MemberHomeSlot;
  state: State;
  listed: boolean;
  preferredForGuide?: boolean;
};

export interface HomeEntry {
  describe?: (item: ActivityHomeModule, context: Selection) => State | null;
  widget?: (data: HomeData, item: WidgetEntry) => State | null;
  fallback?: (slots: HomeSlot[]) => Prompt | undefined;
  substitutes?: string[];
  community?: (data: HomeData) => MemberHome["plaza"];
}

const rules: Partial<Record<string, HomeEntry>> = entrances;
export function entryFor(key: string) {
  return Object.hasOwn(rules, key) ? rules[key] : undefined;
}

export function publicCommunity(data: HomeData) {
  const access = Object.values(rules).find((item) => item?.community)?.community;
  return access?.(data) ?? { can_post: false, album: false };
}

export function selectedSlot(slots: HomeSlot[], { target, activity_id }: Prompt) {
  const widget = widgetIds.find((kind) => kind === target);
  if (widget) {
    const original = originalWidgetId(widget);
    return slots.find(
      ({ value }) =>
        value.kind === widget &&
        (value.instance_id ?? original) === (activity_id?.toLowerCase() ?? original),
    );
  }
  const matches = slots.filter(({ value }) => value.kind === target);
  return activity_id
    ? matches.find(({ value }) => value.instance_id === activity_id.toLowerCase())
    : (matches.find((slot) => slot.preferredForGuide) ?? matches[0]);
}

export function unavailable(slots: HomeSlot[], prompt: Prompt) {
  if (!findBlock(prompt.target)) return prompt.activity_id !== undefined;
  const slot = selectedSlot(slots, prompt);
  return !slot || slot.value.status === "closed";
}
