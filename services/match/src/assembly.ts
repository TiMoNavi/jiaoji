import type { Db } from "@jiaoji/db";
import type { InternalApi, MATCH_INTERNAL } from "@jiaoji/schema";
import { onShutdown, runLoop } from "@jiaoji/service-kit";
import type { Redis } from "ioredis";
import type { remoteSources } from "./main";
import { createScopedMatch } from "./dialogue";
import { createDiscovery, type DiscoveryOptions } from "./discovery";
import { applicationFacts } from "./discovery/application";
import { skillChart } from "./charts";
import type { ExposureConfig } from "./exposure";
import { createExposureLimits, type ExposureRedis } from "./exposure-redis";
import { createFeedbackService } from "./feedback/service";
import { createJournal } from "./journal";
import { createMatchData } from "./member-data";
import type { ChatFn } from "./models";
import { createNeedsService } from "./needs/service";
import { createMatchRefresh, type MatchRefresh } from "./refresh";
import { createRefreshConsumer } from "./refresh/consumer";
import { createMatchRetention } from "./retention";
import { sessionKey } from "./service/sessions";
import type { Reader } from "./service/types";
import { createScopedSessions } from "./session-store";

interface Assembly {
  db: Db;
  redis: Redis;
  sources: ReturnType<typeof remoteSources>;
  chat: ChatFn;
  clock?: () => Date;
  exposure?: ExposureConfig;
}

function adapted(redis: Redis): ExposureRedis {
  return {
    mGet: (keys) => redis.mget(...keys),
    eval: (script, input) =>
      redis.eval(script, input.keys.length, ...input.keys, ...input.arguments),
  };
}

function resources({ db, redis, sources, chat, exposure, clock = () => new Date() }: Assembly) {
  const sessions = createScopedSessions(redis);
  const limits = createExposureLimits(adapted(redis), sources.contact, undefined, exposure);
  const journal = createJournal(db, clock);
  const feedback = createFeedbackService(db, sources, clock);
  const needs = createNeedsService(db, sources, clock, (eventId) => refresh.changed(eventId));
  const policy: DiscoveryOptions = {
    chat,
    sources,
    clock,
    claim: limits.claim,
    reviewExposure: limits.review,
    journal,
    needs,
    loadIntent: async (userId, conversationId, key) => {
      const state = await sessions.get(sessionKey({ userId, conversationId }));
      return state.recommendationIntents?.[key];
    },
  };
  const discovery = createDiscovery(policy);
  const refresh: MatchRefresh = createMatchRefresh(redis, discovery.precompute, clock);
  policy.cache = refresh;
  return { sessions, limits, journal, needs, discovery, feedback, policy, refresh };
}

function background(input: Assembly, state: ReturnType<typeof resources>) {
  const { db, redis, sources } = input;
  const { refresh, sessions, limits, policy } = state;
  const changes = createRefreshConsumer(redis, refresh, sources, { db });
  const retention = createMatchRetention(
    db,
    sources,
    {
      redis,
      async eraseUser(id) {
        await sessions.eraseUser(id);
        await refresh.eraseUser(id);
        await limits.erase(id, +policy.clock());
      },
      async eraseEvent(id) {
        await sessions.eraseEvent(id);
        await refresh.eraseEvent(id);
      },
    },
    policy.clock,
  );
  onShutdown(runLoop("清理推荐数据", retention.poll, 2000));
  onShutdown(
    runLoop(
      "清理到期活动",
      async () => {
        await retention.sweep();
        return 0;
      },
      3600000,
    ),
  );
  onShutdown(runLoop("接收推荐变更", changes.poll, 1000));
  onShutdown(refresh.start());
}

export function assembleMatch(input: Assembly) {
  const { sources, chat } = input;
  const state = resources(input);
  const { sessions, limits, policy, discovery, feedback } = state;
  async function resolveEvent({ userId, eventId, conversationId }: Reader) {
    if (eventId) return eventId;
    if (conversationId) {
      const previous = await sessions.get(sessionKey({ userId, conversationId }));
      if (previous.eventId) return previous.eventId;
    }
    return (await sources.signups.matchEvent({ user_id: userId })).event_id ?? undefined;
  }
  const { service, visible } = createScopedMatch(
    {
      sessions,
      data: createMatchData(sources),
      chat,
      resolveEvent,
      exposure: limits.dialogue,
      now: () => +policy.clock(),
    },
    policy,
  );
  const internal: InternalApi<typeof MATCH_INTERNAL> = {
    sessionVisible: async (query) => ({ visible: await visible(query) }),
    recommendationSource: async (q) => ({
      available: await discovery.source(q.user_id, q.event_id, q.target_id, q.recommendation_id),
    }),
    feedbackSummary: (q) => feedback.summary(q.user_id, q.event_id),
    applicationFacts: (q) => applicationFacts(policy, q),
    skillChart: (q) => skillChart(policy, q, sessions),
  };
  return { service, internal, ...state, start: () => background(input, state) };
}
export type MatchAssembly = ReturnType<typeof assembleMatch>;
