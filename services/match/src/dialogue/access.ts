import type { InternalApi, MATCH_INTERNAL } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { isDeepStrictEqual } from "node:util";
import {
  assertCurrent,
  consentRevision,
  readFrame,
  requireOpen,
  type Frame,
} from "../discovery/access";
import { canReuse, stillVisible, validateRecord } from "../discovery/delivery";
import { forDialogue, gather } from "../discovery/direction";
import type { DiscoveryOptions } from "../discovery";
import { MatchError } from "../service/results";
import { sessionKey } from "../service/sessions";
import type { MatchServiceOptions, Owner, Reader, SessionState } from "../service/types";

export interface Dialogue {
  policy: DiscoveryOptions;
  frame: Frame;
  owner: Owner;
  state: SessionState;
  touched: Set<string>;
}

export function expired(): never {
  throw new MatchError("当前找人记录已失效，请回到活动重新找人");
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
  const known = new Set(rows.map((row) => row.targetId));
  if ([...expected, ...state.seen, ...Object.keys(state.briefs)].some((id) => !known.has(id)))
    expired();
  if (!rows.length) return;
  const pool = await gather(policy, frame);
  for (const row of rows) {
    const intent = state.recommendationIntents?.[row.recommendationId];
    const search = forDialogue(frame, owner.conversationId, intent);
    if (!canReuse(pool, row, search)) expired();
  }
}

export async function openDialogue(
  policy: DiscoveryOptions,
  options: MatchServiceOptions,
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
  return scope;
}

/** 模型调用和交付之间可能发生转场、重新入场、撤回或用途收紧。 */
export async function confirmDialogue(scope: Dialogue) {
  const { frame, policy, touched } = scope;
  const ids = [...new Set([...scope.state.seen, ...Object.keys(scope.state.briefs), ...touched])];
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
  if (frame.ended) {
    const rows = await policy.journal.recent(frame.actor, frame.event.id, frame.admissionId);
    if (
      !rows.some(
        (row) =>
          row.targetId === id && (!key || key === row.recommendationId) && stillVisible(frame, row),
      )
    )
      expired();
  } else if (key && !(await validateRecord(policy, frame.actor, frame.event.id, key, id)))
    expired();
}
