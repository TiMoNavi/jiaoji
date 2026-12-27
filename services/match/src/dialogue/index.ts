import { isDeepStrictEqual } from "node:util";
import { AppError } from "@jiaoji/server";
import { readFrame, assertCurrent } from "../discovery/access";
import type { DiscoveryOptions } from "../discovery";
import {
  createMatchService,
  MatchError,
  type MatchService,
  type MatchServiceOptions,
  type Owner,
} from "../service";
import { sessionKey } from "../service/sessions";
import type { Reader } from "../service/types";
import type { ChatFn } from "../models";
import {
  confirmDialogue,
  detailAccess,
  expired,
  openDialogue,
  visibility,
  type Dialogue,
} from "./access";
import { delivery } from "./delivery";

async function permitted<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AppError && ["forbidden", "not_found", "conflict"].includes(error.code))
      throw new MatchError(error.message);
    throw error;
  }
}

function measured(scope: Dialogue, ask: ChatFn): ChatFn {
  return async (request) => {
    await confirmDialogue(scope);
    const { policy, frame } = scope;
    let usage: Awaited<ReturnType<ChatFn>>["usage"];
    try {
      const reply = await ask(request);
      usage = reply.usage;
      return reply;
    } finally {
      await policy.journal.recordUsage({ eventId: frame.event.id, userId: frame.actor, ...usage });
    }
  };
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
    chat: measured(scope, options.chat),
    eventContext: async () => frame.event,
    resolveEvent: async () => frame.event.id,
  });
  const result = await run(active);
  await confirmDialogue(scope);
  await options.sessions.set(sessionKey(owner), state);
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
  const load = () => readFrame(policy.sources, policy.clock, reader.userId, eventId, [id]);
  const frame = await load();
  await detailAccess(policy, frame, reader, id);
  const active = createMatchService({ ...options, resolveEvent: async () => eventId });
  const detail = await active.getPerson(reader, id);
  const current = await load();
  assertCurrent(frame, current);
  if (
    frame.admissions.get(id) !== current.admissions.get(id) ||
    !isDeepStrictEqual(frame.people.get(id), current.people.get(id))
  )
    expired();
  await detailAccess(policy, current, reader, id);
  return detail;
}

export function createScopedMatch(options: MatchServiceOptions, policy: DiscoveryOptions) {
  function run<T>(owner: Owner, action: (value: MatchService) => Promise<T>, ids: string[] = []) {
    return permitted(async () => {
      const scope = await openDialogue(policy, options, owner, ids);
      return scoped(scope, options, action);
    });
  }
  const service: MatchService = {
    eventInfo: (o) => run(o, (s) => s.eventInfo(o)),
    find: (o, args) => run(o, (s) => s.find(o, args)),
    browse: (o, args) => run(o, (s) => s.browse(o, args)),
    getPerson: (reader, id) => {
      if (!reader.conversationId) return permitted(() => readDetail(options, policy, reader, id));
      const owner = { ...reader, conversationId: reader.conversationId };
      return run(owner, (s) => s.getPerson(owner, id), [id]);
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
