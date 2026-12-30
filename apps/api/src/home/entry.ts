import {
  findBlock,
  type ActivityHomeModule,
  type ActivityHomeSession,
  type MemberHome,
  type MemberHomeSlot,
  type PhaseGuide,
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
  blockedBy?: Prompt;
};
export type HomeSlot = {
  value: MemberHomeSlot;
  state: State;
  listed: boolean;
};

export interface HomeEntry {
  describe?: (item: ActivityHomeModule, context: Selection) => State | null;
  widget?: (data: HomeData) => State | null;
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
  return slots.find(
    ({ value }) =>
      value.kind === target && (!activity_id || value.instance_id === activity_id.toLowerCase()),
  );
}

export function unavailable(slots: HomeSlot[], prompt: Prompt) {
  if (!findBlock(prompt.target)) return prompt.activity_id !== undefined;
  const slot = selectedSlot(slots, prompt);
  return !slot || slot.value.status === "closed";
}
