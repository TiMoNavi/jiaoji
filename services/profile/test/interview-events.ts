import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import {
  BUILTIN_LENSES,
  EventContext,
  type InternalApi,
  type SIGNUP_INTERNAL,
} from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { expect, vi } from "vitest";
import { createProfileModule, type ProfileRoutesOptions } from "../src";
import { createProfileApi } from "../src/public";

const origin = "https://fiction.example";
const workshop = "研究小组";
const walk = "徒步小组";
export const now = "2037-06-01T08:00:00Z";
export const paper = randomUUID();
export const academic: string = randomUUID();
export const casual: string = randomUUID();

function scenario(id: string, kind: "academic" | "casual") {
  return EventContext.parse({
    id,
    title: kind === "academic" ? workshop : walk,
    description: "仅用于测试访谈的虚构活动",
    profile: {
      kind,
      size: 20,
      version: 1,
      audience: "虚构听众",
      match_goals: [],
      phases: [{ id: "one", label: "交流", goal: "交流" }],
      lens: {
        ...BUILTIN_LENSES[kind],
        checklist: [kind === "casual" ? "interests" : "headline", "purpose"],
      },
    },
  });
}

function attendance(user: string) {
  const contexts = new Map([
    [academic, scenario(academic, "academic")],
    [casual, scenario(casual, "casual")],
  ]);
  const entries = new Map(
    [academic, casual].map((id) => [id, { id, ended: false, admission_id: randomUUID() }]),
  );
  const standing = vi.fn<InternalApi<typeof SIGNUP_INTERNAL>["standing"]>(
    async ({ event_id, user_id, verify_event }) => {
      const event = user_id === user && verify_event ? entries.get(event_id) : undefined;
      const member = { role: "member" as const, participant: true, onsite: false };
      return { standing: event ? { ...member, event } : null };
    },
  );
  const signups = {
    standing,
    sharedEvent: async () => ({ event_id: null }),
    activeMembers: async ({ event_id }: { event_id: string }) => ({
      ids: entries.has(event_id) ? [user] : [],
    }),
  };
  const eventContext = vi.fn(async (id: string) => contexts.get(id) ?? null);
  const defaultEvent = vi.fn(async () => academic);
  return { contexts, entries, signups, eventContext, defaultEvent };
}

const unexpected = async (): Promise<never> => {
  throw new Error("不应调用");
};

const material = {
  id: paper,
  kind: "file",
  status: "ready",
  title: "纸桥记录",
  chunks: 1,
  excerpt: "折纸",
};

function options(user: string): ProfileRoutesOptions {
  return {
    clock: () => new Date(now),
    conversations: {
      find: async (id, conversation, module) =>
        id === user && module === "profile" ? { id: conversation, eventId: conversation } : null,
      userTexts: async () => [],
      latestUserAt: async () => null,
      eventId: unexpected,
      bindEvent: unexpected,
      unbindEvent: unexpected,
      create: unexpected,
    },
    identity: {
      card: async (id) => ({
        id,
        displayName: "小文",
        status: "active",
        handle: "paper",
        avatarUpdatedAt: null,
      }),
      byHandle: unexpected,
      defaultMatchConsent: async () => {},
    },
    signups: { sharedEvent: unexpected },
    contacts: { connected: unexpected },
    materials: {
      texts: unexpected,
      digest: async () => ({ items: [material] }),
    },
  };
}

function requests(app: ReturnType<typeof createApp>["app"], user: string) {
  const send = (path: string, method = "GET", body?: unknown, as: string | null = user) =>
    app.request(origin + "/api/me/profile/" + path, {
      method,
      headers: { origin, "Content-Type": "application/json", ...(as ? { "X-Person": as } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  async function read(path: string, method = "GET", body?: unknown) {
    const response = await send(path, method, body);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return response.json();
  }
  return { send, read };
}

export function interviewEvents(db: Db) {
  const user = randomUUID();
  const room = attendance(user);
  const module = createProfileModule(db, async (req) => req.headers.get("X-Person"), origin, {
    ...options(user),
    ...room,
  });
  const { service } = module;
  const api = createProfileApi(db, { page: (id) => service.published(id), signups: room.signups });
  const { app } = createApp([module.register]);
  const { send, read } = requests(app, user);
  const draft = async (id: string) =>
    (await read("draft?event_id=" + id)) as Awaited<ReturnType<typeof service.view>>;
  function tool(conversationId: string, name: string, input: unknown = {}) {
    const tool = module.tools.find((t) => t.definition.name === name)!;
    return tool.run({ userId: user, conversationId, turn: 1 }, input, {
      emitUi: async () => randomUUID(),
    });
  }
  async function ask(id: string, text: string) {
    const options = [text, "其他选项"].map((label) => ({
      label,
      writes: { block: "purpose", value: { statement: label }, text: label },
    }));
    const result = await tool(id, "ui_ask", { questions: [{ question: text, options }] });
    expect(result).toMatchObject({ delivered: true });
    return (result as { card: string }).card;
  }
  return { user, service, api, send, read, draft, tool, ask, ...room };
}
