import type { InternalApi, MATCH_INTERNAL } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { isDeepStrictEqual } from "node:util";
import {
  allowedHistory,
  assertCurrent,
  consentRevision,
  confirmDelivery,
  readFrame,
  requireOpen,
  type Frame,
} from "../discovery/access";
import {
  currentEvidence,
  recommendationDetail,
  reviewReason,
  stillVisible,
} from "../discovery/delivery";
import { dialogueProjects, forDialogue, gather, type Pool } from "../discovery/direction";
import type { DiscoveryOptions } from "../discovery";
import { cardFacts, type ProjectFact } from "../member-data";
import { MatchError } from "../service/results";
import { incomingReason } from "./detail-view";
import { sessionKey } from "../service/sessions";
import type { MatchServiceOptions, Owner, Reader, SessionState } from "../service/types";
import type { MatchCard } from "../types";

export interface Dialogue {
  policy: DiscoveryOptions;
  frame: Frame;
  owner: Owner;
  state: SessionState;
  touched: Set<string>;
  projectInputs?: Map<string, ProjectFact[]>;
}

export function expired(): never {
  throw new MatchError("当前找人记录已失效，请回到活动重新找人");
}

// 候选卡和授权记录分开读取。项目可在读卡后、模型调用前被撤下，不能只看画像发布号。
export async function gatherDialogue(scope: Dialogue, cards: MatchCard[]) {
  const pool = await gather(scope.policy, scope.frame, "dialogue");
  const inputs = new Map<string, ProjectFact[]>();
  for (const card of cards) {
    if (card.eventId !== scope.frame.event.id || !scope.frame.people.has(card.userId)) continue;
    const projects = card.facts.filter((item) => item.id.startsWith("p_"));
    const current = pool.projects?.get(card.userId) ?? [];
    if (!isDeepStrictEqual(projects, cardFacts(current))) expired();
    if (current.length) inputs.set(card.userId, current);
  }
  scope.projectInputs = inputs;
  return pool;
}

async function confirmProjects(scope: Dialogue, projects?: Pool["projects"]) {
  const { projectInputs, touched, policy, frame } = scope;
  if (!projectInputs?.size) return;
  const latest = projects ?? (await dialogueProjects(policy, frame));
  for (const id of touched) {
    const prior = projectInputs.get(id);
    if (prior && !isDeepStrictEqual(prior, latest.get(id))) expired();
  }
}

function binding(frame: Frame) {
  return {
    eventId: frame.event.id,
    phaseId: frame.phaseId,
    phaseVersion: frame.phaseVersion,
    admissionId: frame.admissionId,
    viewerPublication: frame.viewer.pub_no,
    viewerConsentRevision: frame.consented
      ? (consentRevision(frame.viewer) ?? "consented")
      : "disabled",
  };
}

function verifyBinding(frame: Frame, state: SessionState) {
  const { eventId, phaseId, phaseVersion, admissionId, viewerPublication, viewerConsentRevision } =
    state;
  if (
    !isDeepStrictEqual(binding(frame), {
      eventId,
      phaseId,
      phaseVersion,
      admissionId,
      viewerPublication,
      viewerConsentRevision,
    })
  )
    expired();
}

// 旧对话的逐条对照没有推荐号。只有这人仅出现过一次且只留下一份对照，才可补上对应关系。
function bindLegacy(state: SessionState, id: string, key: string) {
  const entries = state.runs.flatMap((run) => run.people.filter((person) => person.id === id));
  const [only] = entries;
  if (entries.length === 1 && only && !only.recommendation_id) only.recommendation_id = key;
}

function refreshBrief(
  state: SessionState,
  id: string,
  key: string,
  reason: string,
  unique: boolean,
) {
  const brief = state.briefs[id];
  if (brief?.recommendation_id && brief.recommendation_id !== key) expired();
  const selected = brief?.recommendation_id === key || unique ? brief : undefined;
  state.briefs[id] = {
    ...(selected?.angle ? { angle: selected.angle } : {}),
    ...(selected?.fit ? { fit: selected.fit } : {}),
    recommendation_id: key,
    reason,
  };
  if (unique && selected?.fit) bindLegacy(state, id, key);
}

async function validate(scope: Dialogue, required: boolean, expected: string[]) {
  const { policy, frame, owner, state } = scope;
  requireOpen(frame);
  const rows = await policy.journal.session(frame.actor, frame.event.id, owner.conversationId);
  if (!state.eventId) {
    if (required || expected.length || rows.length || state.runs.length || state.seen.length)
      expired();
    Object.assign(state, binding(frame));
    return;
  }
  verifyBinding(frame, state);
  const latest = new Map(rows.map((row) => [row.targetId, row]));
  if ([...expected, ...state.seen, ...Object.keys(state.briefs)].some((id) => !latest.has(id)))
    expired();
  if (!rows.length) return confirmProjects(scope);
  const pool = await gather(policy, frame, "dialogue");
  await confirmProjects(scope, pool.projects);
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.sessionId !== owner.conversationId.toLowerCase()) expired();
    const intent = state.recommendationIntents?.[row.recommendationId];
    const search = forDialogue(frame, owner.conversationId, intent);
    const card = currentEvidence(pool, row, search);
    if (!card) expired();
    const { targetId, recommendationId } = row;
    if (latest.get(targetId) === row)
      refreshBrief(state, targetId, recommendationId, card.reason, !seen.has(targetId));
    seen.add(targetId);
  }
}

function sessionPeople({ state, touched }: Dialogue) {
  return [...new Set([...state.seen, ...Object.keys(state.briefs), ...touched])];
}

export async function confirmSession(scope: Dialogue) {
  await confirmDelivery(scope.policy.sources, scope.frame, sessionPeople(scope));
}

export async function openDialogue(
  policy: DiscoveryOptions,
  options: Pick<MatchServiceOptions, "sessions" | "resolveEvent">,
  owner: Owner,
  expected: string[],
  required = false,
) {
  const id = owner.eventId ?? (await options.resolveEvent(owner));
  if (!id) expired();
  const frame = await readFrame(policy.sources, policy.clock, owner.userId, id);
  requireOpen(frame);
  const state = await options.sessions.get(sessionKey(owner));
  const scope = { policy, frame, owner, state, touched: new Set(expected) };
  await validate(scope, required, expected);
  await confirmSession(scope);
  return scope;
}

/** 模型调用和交付之间可能发生转场、重新入场、撤回或用途收紧。 */
export async function confirmDialogue(scope: Dialogue) {
  const { frame, policy } = scope;
  const ids = sessionPeople(scope);
  const latest = await readFrame(policy.sources, policy.clock, frame.actor, frame.event.id, ids);
  assertCurrent(frame, latest);
  if (!isDeepStrictEqual(frame.viewer, latest.viewer)) expired();
  for (const id of ids) {
    if (
      !latest.people.has(id) ||
      latest.admissions.get(id) !== frame.admissions.get(id) ||
      !isDeepStrictEqual(frame.people.get(id), latest.people.get(id))
    )
      expired();
  }
  await validate({ ...scope, frame: latest }, true, []);
  await confirmDelivery(policy.sources, frame, ids);
}

export function visibility(policy: DiscoveryOptions, options: MatchServiceOptions) {
  type Check = Parameters<InternalApi<typeof MATCH_INTERNAL>["sessionVisible"]>[0];
  return async (input: Check) => {
    const owner = {
      userId: input.user_id,
      eventId: input.event_id,
      conversationId: input.session_id,
    };
    try {
      await openDialogue(policy, options, owner, input.expected_ids, input.require_history);
      return true;
    } catch (error) {
      if (error instanceof MatchError) return false;
      if (error instanceof AppError && ["forbidden", "not_found", "conflict"].includes(error.code))
        return false;
      throw error;
    }
  };
}

export async function detailAccess(
  policy: DiscoveryOptions,
  frame: Frame,
  reader: Reader,
  id: string,
) {
  const { recommendationId: key } = reader;
  if (!frame.people.has(id)) expired();
  if (reader.grantId) return incomingReason(policy, frame, id);
  if (frame.ended) {
    const rows = await policy.journal.recent(frame.actor, frame.event.id, frame.admissionId);
    const row = rows.find((item) => item.targetId === id);
    if (!row || (key && key.toLowerCase() !== row.recommendationId) || !stillVisible(frame, row))
      expired();
    if (!(await allowedHistory(policy, frame, [row])).length) expired();
    return key ? { recommendation_id: row.recommendationId, reason: reviewReason } : undefined;
  }
  if (!key) return;
  const source = await recommendationDetail(policy, frame.actor, frame.event.id, key, id);
  if (!source) expired();
  return source;
}
