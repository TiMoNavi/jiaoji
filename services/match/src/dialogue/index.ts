import { isDeepStrictEqual } from "node:util";
import { AppError } from "@jiaoji/server";
import {
  confirmPeople,
  contactFrame,
  participant,
  readFrame,
  assertCurrent,
} from "../discovery/access";
import type { DiscoveryOptions } from "../discovery";
import {
  createMatchService,
  MatchError,
  type MatchService,
  type MatchServiceOptions,
  type Owner,
} from "../service";
import { detailSourceError } from "../service/results";
import { sessionKey } from "../service/sessions";
import type { Reader } from "../service/types";
import { measured } from "../measured";
import {
  confirmDialogue,
  detailAccess,
  expired,
  openDialogue,
  visibility,
  type Dialogue,
} from "./access";
import { delivery } from "./delivery";
import { confirmIncoming, detailView } from "./detail-view";

async function permitted<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AppError && ["forbidden", "not_found", "conflict"].includes(error.code))
      throw new MatchError(error.message);
    throw error;
  }
}

async function scoped<T>(
  scope: Dialogue,
  options: MatchServiceOptions,
  run: (service: MatchService) => Promise<T>,
) {
  const { owner, state, frame } = scope;
  const sessions = {
    get: async () => state,
    set: async (_key: string, next: typeof state) => {
      if (next !== state) expired();
    },
  };
  const active = createMatchService({
    ...options,
    sessions,
    delivery: delivery(scope),
    chat: measured(scope.policy, frame, options.chat, () => confirmDialogue(scope)),
    eventContext: async () => frame.event,
    resolveEvent: async () => frame.event.id,
  });
  const result = await run(active);
  await confirmDialogue(scope);
  await options.sessions.set(sessionKey(owner), state);
  await confirmPeople(scope.policy.sources, frame.event.id);
  return result;
}

async function readDetail(
  options: MatchServiceOptions,
  policy: DiscoveryOptions,
  reader: Reader,
  id: string,
) {
  const eventId = reader.eventId ?? (await options.resolveEvent(reader));
  if (!eventId) expired();
  const verifyLetter = (grant: string) =>
    confirmIncoming(policy, eventId, reader.userId, id, grant);
  if (reader.grantId) await verifyLetter(reader.grantId);
  const load = () =>
    reader.grantId
      ? contactFrame(policy.sources, policy.clock, reader.userId, eventId, id)
      : readFrame(policy.sources, policy.clock, reader.userId, eventId, [id]);
  const frame = await load();
  const prior = await detailAccess(policy, frame, reader, id);
  const active = createMatchService({ ...options, resolveEvent: async () => eventId });
  const result = await active.getPerson({ userId: reader.userId, eventId }, id);
  if (reader.grantId && !result.page) expired();
  const detail = await detailView(policy, frame, id, result);
  const current = await load();
  assertCurrent(frame, current);
  if (
    frame.admissions.get(id) !== current.admissions.get(id) ||
    !isDeepStrictEqual(frame.viewer, current.viewer) ||
    !isDeepStrictEqual(frame.people.get(id), current.people.get(id))
  )
    expired();
  const latest = await detailAccess(policy, current, reader, id);
  if (!isDeepStrictEqual(prior, latest)) expired();
  if (reader.grantId) await verifyLetter(reader.grantId);
  else await confirmPeople(policy.sources, eventId);
  return latest ? { ...detail, brief: { ...detail.brief, ...latest } } : detail;
}

// 查询日程等活动事实属于普通问答。只检查当次入场，不读取或新建找人会话。
async function facts(options: MatchServiceOptions, policy: DiscoveryOptions, owner: Owner) {
  const id = owner.eventId ?? (await options.resolveEvent(owner));
  if (!id) expired();
  const current = () => participant(policy.sources, owner.userId, id);
  const before = await current();
  const reader = createMatchService({
    ...options,
    resolveEvent: async () => id,
    eventContext: async () => before.event,
  });
  const info = await reader.eventInfo(owner, before.peopleEnabled);
  const after = await current();
  if (
    before.admissionId !== after.admissionId ||
    before.phaseVersion !== after.phaseVersion ||
    before.peopleEnabled !== after.peopleEnabled
  )
    expired();
  return info;
}

export function createScopedMatch(options: MatchServiceOptions, policy: DiscoveryOptions) {
  function run<T>(
    owner: Owner,
    action: (value: MatchService, frame: Dialogue["frame"]) => Promise<T>,
    ids: string[] = [],
  ) {
    return permitted(async () => {
      const scope = await openDialogue(policy, options, owner, ids);
      return scoped(scope, options, (service) => action(service, scope.frame));
    });
  }
  const service: MatchService = {
    eventInfo: (o) => permitted(() => facts(options, policy, o)),
    find: (o, args) => run(o, (s) => s.find(o, args)),
    browse: (o, args) => run(o, (s) => s.browse(o, args)),
    getPerson: async (reader, id) => {
      const issue = detailSourceError(reader);
      if (issue) throw new MatchError(issue);
      if (!reader.conversationId) return permitted(() => readDetail(options, policy, reader, id));
      const owner = { ...reader, conversationId: reader.conversationId };
      return run(
        owner,
        async (s, frame) => detailView(policy, frame, id, await s.getPerson(owner, id)),
        [id],
      );
    },
    cards: (o, ids) => run(o, (s) => s.cards(o, ids), ids),
    compareTable: (o, ids, focus) => run(o, (s) => s.compareTable(o, ids, focus), ids),
    askAbout: (o, ids, question) => run(o, (s) => s.askAbout(o, ids, question), ids),
    compare: (o, ids, focus) => run(o, (s) => s.compare(o, ids, focus), ids),
    need: (o, id) => run(o, (s) => s.need(o, id)),
    shortlist: (o) => run(o, (s) => s.shortlist(o)),
    feedback: (o, args) => run(o, (s) => s.feedback(o, args), args.ids),
    introduce: (o, args) => run(o, (s) => s.introduce(o, args), [args.id]),
  };
  return { service, visible: visibility(policy, options) };
}
