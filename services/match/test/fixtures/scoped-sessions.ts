import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, it } from "vitest";
import { emptySession } from "../../src/service/sessions";
import { createScopedSessions } from "../../src/session-store";

const url = process.env.TEST_REDIS_URL;
export const check = it.skipIf(!url);
export let redis: Redis;
const scope = randomUUID();
export const prefix = `jiaoji:match:scoped:v1:${scope}:`;
const legacyKeys = new Set<string>();

beforeAll(async () => {
  if (!url) return;
  redis = new Redis(url, { lazyConnect: true, commandTimeout: 2500, maxRetriesPerRequest: 1 });
  await redis.connect();
});
afterAll(() => redis?.disconnect());

export async function keys() {
  const names: string[] = [];
  let cursor = "0";
  do {
    const page = await redis.scan(cursor, "MATCH", prefix + "*", "COUNT", 100);
    names.push(...page[1]);
    cursor = page[0];
  } while (cursor !== "0");
  return names;
}

afterEach(async () => {
  if (!url) return;
  const own = [...(await keys()), ...legacyKeys];
  if (own.length > 0) await redis.del(...own);
  legacyKeys.clear();
});

export function sample(event = randomUUID(), viewer = randomUUID(), target = randomUUID()) {
  const key = viewer + ":" + randomUUID();
  const record = () => ({
    ...emptySession(),
    eventId: event as string,
    phaseVersion: 3,
    phaseId: "demo",
    viewerPublication: 4,
    admissionId: randomUUID() as string,
    seen: [target] as string[],
  });
  return { event, viewer, target, key, record, dataKey: prefix + "data:" + key };
}

export const store = (connection = redis) => createScopedSessions(connection, { scope });

export async function legacy(key: string) {
  const name = "jiaoji:match:" + key;
  await redis.set(name, JSON.stringify({ ...emptySession(), hints: ["虚构旧问答"] }), "EX", 86400);
  legacyKeys.add(name);
  return name;
}
