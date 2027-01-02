import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { EventGate, RetentionPage } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import type { Redis } from "ioredis";
import { expect, vi } from "vitest";
import { createAgentEraser, type AgentServiceOptions } from "../src/main";
import { agentRuns, conversations, messages, toolCalls } from "../src/db";
import type { ConversationModule } from "../src/store";
import type { Redis as Client } from "../src/replay";

export const end = "2026-10-01T02:00:00.000Z";
export const dueAt = Date.parse(end) + 30 * 86400000;

function gate(id: string): EventGate {
  return {
    id,
    status: "published",
    title: "虚构云梯工坊",
    invite_code: null,
    join_policy: "open",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    capacity: null,
    ends_at: end,
    created_at: "2026-09-01T00:00:00.000Z",
  };
}

function statuses() {
  const reports = { batches: [] as string[][], known: new Set<string>(), fail: false };
  const cards = (ids: string[]) => {
    reports.batches.push(ids);
    if (reports.fail) return new Response(null, { status: 400 });
    return Response.json({
      cards: ids
        .filter((id) => reports.known.has(id))
        .map((id) => ({
          id,
          status: "deleting",
          displayName: "已注销用户",
          handle: null,
          avatarUpdatedAt: null,
        })),
    });
  };
  return { reports, cards };
}

function transport() {
  const { reports, cards } = statuses();
  const gates = new Map<string, EventGate>();
  const pages = new Map<string, RetentionPage>();
  const deleting = new Set<string>();
  const calls: string[] = [];
  const send: typeof fetch = async (url, options) => {
    const input = JSON.parse(String(options?.body));
    const path = new URL(String(url)).pathname;
    if (path === "/internal/identity/cards") return cards(input.ids);
    if (path === "/internal/identity/isDeleting")
      return Response.json({ deleting: deleting.has(input.user_id) });
    if (path === "/internal/event/gates") {
      return Response.json({
        events: input.event_ids.flatMap((id: string) => gates.get(id) ?? []),
      });
    }
    if (path !== "/internal/event/retentionDue" || input.limit !== 100) throw new Error("意外请求");
    const cursor = input.cursor ?? "";
    calls.push(cursor);
    const page = pages.get(cursor);
    return page ? Response.json(page) : new Response(null, { status: 400 });
  };
  function page(ids: string[], cursor = "", more = false) {
    for (const id of ids) gates.set(id, gate(id));
    pages.set(cursor, {
      items: ids.map((event_id) => ({ event_id, ends_at: end })),
      next_cursor: more ? ids.at(-1)! : null,
    });
  }
  return { gates, pages, deleting, calls, send, page, reports };
}

type Entry = [string, string[]];
function stream() {
  const entries: Entry[] = [];
  const acknowledgements: string[] = [];
  const emit = (topic: string, payload: unknown, id = randomUUID()) => {
    entries.push([
      id,
      ["id", id, "topic", topic, "key", "event", "payload", JSON.stringify(payload)],
    ]);
    return id;
  };
  const bus = {
    xgroup: vi.fn(),
    xpending: async () => [],
    xautoclaim: async () => ["0-0", []],
    xreadgroup: async () => [["stream", entries.slice()]],
    xack: async (_name: string, _group: string, id: string) => {
      acknowledgements.push(id);
      entries.splice(
        entries.findIndex((entry) => entry[0] === id),
        1,
      );
    },
  };
  return { emit, bus, acknowledgements };
}

function cache() {
  const values = new Map<string, string>();
  const settings = { fail: false };
  const retired = new Set<string>();
  const forget = vi.fn(async (script: string, count: number, ...args: string[]) => {
    if (settings.fail) throw new Error("模拟缓存不可用");
    const amount = Number(args[count]);
    expect(script).toContain("DEL");
    for (let i = 0; i < count; i++) {
      const key = args[i]!;
      if (i < amount * 4 && i % 4 === 3) retired.add(key);
      else values.delete(key);
    }
    return amount;
  });
  const client = {
    async eval(_script: string, input: { keys: string[]; arguments: string[] }) {
      const [first, second, third, fourth] = input.keys;
      const [payload, , runId] = input.arguments;
      if (!fourth) {
        if (values.get(first!) !== payload || retired.has(second!)) return 0;
        values.set(third!, input.arguments[1]!);
      } else {
        if (retired.has(third!) || values.get(fourth) !== runId) return 0;
        values.set(first!, "1");
        values.set(second!, payload!);
      }
      return 1;
    },
  };
  return { values, settings, forget, retired, client: client as unknown as Client };
}

export function fixture(db: Db, secure = true) {
  const source = transport(),
    queue = stream(),
    memory = cache();
  const now = { time: dueAt };
  const options: AgentServiceOptions = {
    db,
    token: randomUUID(),
    identityUrl: "http://identity.invalid",
    origin: "https://web.invalid",
    fileUrl: "http://file.invalid",
    toolUrls: [],
    eventUrl: "http://event.invalid",
    callers: secure ? {} : undefined,
    fetch: source.send,
  };
  const redis = { ...queue.bus, eval: memory.forget } as unknown as Redis;
  const job = createAgentEraser(options, redis, () => new Date(now.time));
  const add = (eventId: string, setup: Settings = {}) => seed(db, memory.values, eventId, setup);
  return { ...source, ...queue, ...memory, job, now, add, options };
}

type Settings = {
  role?: ConversationModule;
  owner?: string;
  expected?: string[];
  soft?: boolean;
  old?: boolean;
};
async function seed(db: Db, values: Map<string, string>, eventId: string, settings: Settings) {
  const id = randomUUID(),
    run = randomUUID(),
    owner = settings.owner ?? randomUUID();
  const state = settings.old
    ? { legacy: true }
    : {
        assistantRevision: "v1",
        review: { expected_ids: settings.expected ?? [], require_history: true },
      };
  await db.insert(conversations).values({
    id,
    userId: owner,
    eventId,
    module: settings.role ?? "people",
    title: "旧云梯交流",
    state,
    librechatConversationId: randomUUID(),
    deletedAt: settings.soft ? new Date(dueAt - 3) : null,
  });
  await db.insert(messages).values(
    ["user", "assistant"].map((role, seq) => ({
      conversationId: id,
      seq: seq + 1,
      role,
      content: "纸夹会搭云梯",
      attachments: [randomUUID()],
      toolSummary: { text: "虚构交流" },
    })),
  );
  await db
    .insert(agentRuns)
    .values({ runId: run, conversationId: id, model: "fiction", tokensIn: 77, status: "running" });
  await db.insert(toolCalls).values({ runId: run, seq: 1, factsRead: ["虚构人物"] });
  const prefix = "jiaoji:agent:" + id;
  const keys = [prefix + ":seq", prefix + ":events", prefix + ":lock", "jiaoji:delegation:" + run];
  for (const key of keys) values.set(key, run);
  const verify = checker(db, values, { id, run, owner, state, keys });
  return { id, run, keys, verify, owner };
}

function checker(
  db: Db,
  values: Map<string, string>,
  {
    id,
    run,
    owner,
    state,
    keys,
  }: { id: string; run: string; owner: string; state: unknown; keys: string[] },
) {
  async function verify(gone: boolean) {
    const rows = await db.select().from(conversations).where(eq(conversations.id, id));
    expect(rows).toHaveLength(gone ? 0 : 1);
    if (!gone) expect(rows[0]).toMatchObject({ state, title: "旧云梯交流", userId: owner });
    expect(await db.select().from(messages).where(eq(messages.conversationId, id))).toHaveLength(
      gone ? 0 : 2,
    );
    expect(await db.select().from(toolCalls).where(eq(toolCalls.runId, run))).toHaveLength(
      gone ? 0 : 1,
    );
    const [record] = await db.select().from(agentRuns).where(eq(agentRuns.runId, run));
    expect(record).toMatchObject({ conversationId: gone ? null : id, tokensIn: 77 });
    expect(keys.map((key) => values.has(key))).toEqual(keys.map(() => !gone));
  }
  return verify;
}
