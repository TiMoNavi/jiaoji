import { isDeepStrictEqual } from "node:util";
import {
  SkillChart,
  type InternalApi,
  type MATCH_INTERNAL,
  type ProfileCandidate,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { confirmDialogue, openDialogue, type Dialogue } from "../dialogue/access";
import { confirmDelivery, currentRoster, planetRoster, type Frame } from "../discovery/access";
import { again } from "../discovery/delivery";
import type { DiscoveryOptions } from "../discovery/options";
import { safeText } from "../evidence/authorization";
import { MatchError } from "../service/results";
import type { MatchSessions } from "../service/types";
import { chartRows } from "./rows";

type Query = Parameters<InternalApi<typeof MATCH_INTERNAL>["skillChart"]>[0];

function hidden(): never {
  throw new AppError("forbidden", "图表的查看权限已变化，请回活动重新提问");
}

function subject(profile: ProfileCandidate, actor: string) {
  const self = profile.user_id === actor;
  const name = profile.display_name?.trim();
  const title = name && safeText(name) ? name.slice(0, 40) : "本场成员";
  return { id: profile.user_id, name: self ? "你" : title, self };
}

async function available(options: DiscoveryOptions, frame: Frame) {
  const roster = await planetRoster(options, frame, [...frame.people.keys()]);
  if (!roster.visible)
    throw new AppError("forbidden", "主办方未向你开放本场名单，无法查看全场图表");
  return roster;
}

// 查全场不领曝光、不生成推荐号。只有前后两次都在场且授权相同的人才可参与统计。
async function eventProfiles({ policy, frame }: Dialogue) {
  const allowed = await available(policy, frame);
  const current = await again(policy, frame, [...allowed.people.keys()]);
  const latest = await available(policy, current);
  const profiles: ProfileCandidate[] = [];
  if (frame.consented && isDeepStrictEqual(frame.viewer, latest.viewer))
    profiles.push(latest.viewer);
  for (const [id, person] of latest.people) {
    if (frame.admissions.get(id) !== latest.admissions.get(id)) continue;
    if (isDeepStrictEqual(allowed.people.get(id), person)) profiles.push(person);
  }
  return profiles;
}

async function sources(scope: Dialogue, { kind, person_id }: Query["chart"]) {
  if (kind === "event") return eventProfiles(scope);
  const { state, frame } = scope;
  if (!person_id || !state.seen.includes(person_id)) return hidden();
  const person = frame.people.get(person_id);
  if (!person || !state.briefs[person_id]?.recommendation_id) return hidden();
  await confirmDialogue(scope);
  return kind === "pair" ? [frame.viewer, person] : [person];
}

export async function skillChart(options: DiscoveryOptions, query: Query, sessions: MatchSessions) {
  const { user_id: userId, chart } = query;
  const { kind, event_id: eventId, conversation_id: conversationId, person_id } = chart;
  const owner = { userId, eventId, conversationId };
  const lookup = { sessions, resolveEvent: async () => eventId };
  try {
    const scope = await openDialogue(
      options,
      lookup,
      owner,
      person_id ? [person_id] : [],
      !!person_id,
    );
    const profiles = await sources(scope, chart);
    const targets = profiles.map((person) => person.user_id);
    if (kind === "event") {
      if (!(await currentRoster(options, scope.frame, targets))) return hidden();
    } else await confirmDelivery(options.sources, scope.frame, targets);
    const rows = chartRows(profiles, kind);
    const shown = new Set(rows.flatMap((row) => row.evidence.map((item) => item.person_id)));
    const people = profiles
      .filter((person) => kind !== "event" || shown.has(person.user_id))
      .map((person) => subject(person, userId));
    return SkillChart.parse({ kind, people, rows });
  } catch (error) {
    if (error instanceof MatchError) return hidden();
    throw error;
  }
}
