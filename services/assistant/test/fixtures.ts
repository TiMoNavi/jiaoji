import { randomUUID } from "node:crypto";
import { vi } from "vitest";
import type { Db } from "@jiaoji/db";
import {
  ACTIVITY_KINDS,
  CAPABILITIES,
  toMcpToolName,
  type ActivityKind,
  type EventAccessFlags,
  type AssistantBinding,
} from "@jiaoji/schema";
import type { AgentTool } from "@jiaoji/server";
import { createAssistantService } from "../src/service";
import type { assistants } from "../src/db";

function board() {
  const eventId = randomUUID();
  const organizer = randomUUID();
  const owner = { userId: randomUUID(), conversationId: randomUUID(), turn: 1 };
  return {
    eventId,
    organizer,
    owner,
    role: "member" as "member" | "organizer" | null,
    admission: randomUUID(),
    ended: false,
    authorized: true,
    current: eventId as string | null,
    matched: eventId as string | null,
    published: true,
    entrances: undefined as EventAccessFlags | undefined,
    kinds: [...ACTIVITY_KINDS] as ActivityKind[],
    missing: [] as string[],
    settings: [] as (typeof assistants.$inferSelect)[],
  };
}

function verifyStanding(state: ReturnType<typeof board>) {
  const standing = vi.fn(
    async ({
      user_id,
      event_id,
      verify_event,
    }: {
      user_id: string;
      event_id: string;
      verify_event?: true;
    }) => {
      const role = user_id === state.organizer ? ("organizer" as const) : state.role;
      if (!role || event_id !== state.eventId) return { standing: null };
      const event = {
        id: state.eventId,
        ended: state.ended,
        admission_id: state.admission,
        entrances: state.entrances,
      };
      return {
        standing: {
          role,
          participant: true,
          onsite: false,
          ...(verify_event && state.authorized ? { event } : {}),
        },
      };
    },
  );
  return standing;
}

function permissions(state: ReturnType<typeof board>) {
  const standing = verifyStanding(state);
  const enabledKinds = vi.fn(async () => ({
    kinds: state.kinds,
    ...(state.entrances ? { entrances: state.entrances } : {}),
  }));
  const publishedUserIds = vi.fn(async () => ({
    ids: state.published ? [state.owner.userId] : [],
    public_ids: [],
  }));
  return {
    signups: {
      standing,
      role: async () => ({ role: state.role }),
      currentEvent: async () => ({ event_id: state.current }),
      matchEvent: async () => ({ event_id: state.matched }),
    },
    activities: { enabledKinds },
    profiles: { publishedUserIds },
  };
}

function request(state: ReturnType<typeof board>, tool: string, input: unknown = {}) {
  return {
    owner: state.owner,
    namespace: tool.split(".")[0]!,
    name: toMcpToolName(tool),
    input,
  };
}

export function paperWorkshop() {
  const state = board();
  const permissionsApi = permissions(state);
  const record = vi.fn(async (_value: unknown) => undefined);
  const database = {
    select: () => ({ from: () => ({ where: async () => state.settings }) }),
    insert: () => ({ values: record }),
  };
  const run = vi.fn<AgentTool["run"]>(async () => ({ found: true }));
  const tools = vi.fn(async () =>
    CAPABILITIES.flatMap(({ tools }) => tools)
      .filter((name) => !state.missing.includes(name))
      .map((name) => ({
        namespace: name.split(".")[0]!,
        definition: { name: toMcpToolName(name), inputSchema: { type: "object" as const } },
        run,
      })),
  );
  const service = createAssistantService(database as unknown as Db, { ...permissionsApi, tools });
  const binding: AssistantBinding = { ref: "preset:people", event_id: state.eventId };
  const resolve = async (purpose: "people" | "activity" = "people") =>
    (await service.api.resolve({ user_id: state.owner.userId, preset: "people", purpose }))
      .assistant;
  const call = (tool: string, context = binding, input: unknown = {}) =>
    service.api.call({ ...context, ...request(state, tool, input) });
  const close = () =>
    state.settings.push({
      id: randomUUID(),
      eventId: state.eventId,
      name: "纸桥工坊",
      preset: "people",
      instructions: "请介绍本场纸桥工坊。",
      capabilities: CAPABILITIES.map(({ name }) => name),
      enabled: false,
      version: 1,
      updatedAt: new Date(),
    });
  return { state, service, binding, run, tools, record, resolve, call, close, ...permissionsApi };
}
