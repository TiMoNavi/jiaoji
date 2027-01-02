import { agentRuns, conversations, messages, runtimeAgents, toolCalls } from "./db";
import { createConversations } from "./public";
import { initialState, peopleRecords, selectedState } from "./people-history";
import type { Db } from "@jiaoji/db";
import type { EventTx } from "@jiaoji/service-kit";
import type { MatchReview } from "./people-check";
import { and, desc, eq, isNull, isNotNull, inArray } from "drizzle-orm";
import type { AgentMessage } from "./librechat";
import type { RuntimeAgents } from "./librechat-agents";

export function createRuntimeAgents(db: Db): RuntimeAgents {
  const get: RuntimeAgents["get"] = async (ref) => {
    const [row] = await db.select().from(runtimeAgents).where(eq(runtimeAgents.ref, ref));
    return row;
  };
  return {
    get,
    async claim(ref, agentId, fingerprint) {
      await db
        .insert(runtimeAgents)
        .values({ ref, agentId, fingerprint, updatedAt: new Date() })
        .onConflictDoNothing();
      return (await get(ref))!.agentId;
    },
    async update(ref, agentId, fingerprint) {
      await db
        .update(runtimeAgents)
        .set({ agentId, fingerprint, updatedAt: new Date() })
        .where(eq(runtimeAgents.ref, ref));
    },
  };
}

export type ConversationModule = "profile" | "event" | "people" | "activity";
type AssistantLink = { eventId: string; revision: string; selected?: true };
type InterviewLink = { eventId: string; admissionId: string };
function binding(link: AssistantLink | InterviewLink, module: ConversationModule) {
  const state =
    "revision" in link
      ? initialState(link.revision, module === "people", link.selected)
      : { profileAdmission: link.admissionId };
  return { eventId: link.eventId, state };
}

export function profileLink({ eventId, state }: { eventId: string | null; state: unknown }) {
  const admissionId =
    state &&
    typeof state === "object" &&
    "profileAdmission" in state &&
    typeof state.profileAdmission === "string"
      ? state.profileAdmission
      : null;
  return { eventId, admissionId };
}

function boundConversations(db: Db) {
  async function record(id: string, userId: string, modules: ConversationModule[]) {
    const [row] = await db
      .select({ eventId: conversations.eventId, state: conversations.state })
      .from(conversations)
      .where(
        and(
          eq(conversations.id, id),
          eq(conversations.userId, userId),
          inArray(conversations.module, modules),
          isNull(conversations.deletedAt),
        ),
      );
    return row;
  }
  return {
    async assistantScope(id: string, userId: string) {
      const row = await record(id, userId, ["people", "activity"]);
      return row ? { eventId: row.eventId, selected: selectedState(row.state) } : null;
    },
    async profileScope(id: string, userId: string) {
      const row = await record(id, userId, ["profile"]);
      return row ? profileLink(row) : null;
    },
  };
}

function hasRevision(state: unknown, revision: string) {
  return (
    !!state &&
    typeof state === "object" &&
    "assistantRevision" in state &&
    state.assistantRevision === revision
  );
}

function assistantConversations(db: Db) {
  return {
    async create(
      id: string,
      userId: string,
      module: ConversationModule = "profile",
      link?: AssistantLink | InterviewLink,
    ) {
      await db
        .insert(conversations)
        .values({
          id,
          userId,
          module,
          ...(link ? binding(link, module) : {}),
        })
        .onConflictDoNothing();
    },
    async matches(id: string, userId: string, module: ConversationModule, link: AssistantLink) {
      const [match] = await db
        .select({ state: conversations.state })
        .from(conversations)
        .where(
          and(
            eq(conversations.id, id),
            eq(conversations.userId, userId),
            eq(conversations.module, module),
            eq(conversations.eventId, link.eventId),
            isNull(conversations.deletedAt),
          ),
        );
      return (
        hasRevision(match?.state, link.revision) && selectedState(match?.state) === !!link.selected
      );
    },
  };
}

function conversationRows(db: Db) {
  return {
    async owner(id: string) {
      const [row] = await db
        .select({ userId: conversations.userId })
        .from(conversations)
        .where(and(eq(conversations.id, id), isNull(conversations.deletedAt)));
      return row?.userId;
    },
    async module(id: string) {
      const [row] = await db
        .select({ module: conversations.module })
        .from(conversations)
        .where(eq(conversations.id, id));
      return row?.module;
    },
    async remove(id: string, userId: string) {
      const [row] = await db
        .update(conversations)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(conversations.id, id),
            eq(conversations.userId, userId),
            isNull(conversations.deletedAt),
          ),
        )
        .returning({ id: conversations.id });
      return Boolean(row);
    },
  };
}

async function lockConversation(tx: EventTx, id: string) {
  const [entry] = await tx
    .select({ id: conversations.id, userId: conversations.userId })
    .from(conversations)
    .where(and(eq(conversations.id, id), isNull(conversations.deletedAt)))
    .for("update");
  return entry;
}

async function lockRun(tx: EventTx, id: string) {
  const [run] = await tx
    .select({ conversationId: agentRuns.conversationId })
    .from(agentRuns)
    .where(and(eq(agentRuns.runId, id), isNotNull(agentRuns.conversationId)))
    .for("update");
  return run?.conversationId;
}

function turnHistory(db: Db) {
  return {
    async begin(input: {
      userId: string;
      conversationId: string;
      runId: string;
      messageId: string;
      model: string;
      content: string;
    }) {
      const { conversationId, runId, model, messageId, content } = input;
      return db.transaction(async (tx) => {
        const entry = await lockConversation(tx, conversationId);
        if (!entry || entry.userId !== input.userId) throw new Error("对话不存在或已清理");
        const history = await tx
          .select({ role: messages.role, content: messages.content, seq: messages.seq })
          .from(messages)
          .where(eq(messages.conversationId, conversationId))
          .orderBy(desc(messages.seq))
          .limit(20);
        const seq = (history[0]?.seq ?? 0) + 1;
        await tx
          .insert(messages)
          .values({ id: messageId, conversationId, role: "user", content, seq });
        await tx
          .insert(agentRuns)
          .values({ runId, conversationId, model, status: "running", startedAt: new Date() });
        const context: AgentMessage[] = history
          .reverse()
          .flatMap(({ role, content }) =>
            content && (role === "assistant" || role === "user") ? [{ role, content }] : [],
          );
        return { seq, context };
      });
    },
  };
}

function turnResults(db: Db) {
  return {
    async finish(input: {
      conversationId: string;
      runId: string;
      messageId: string;
      content: string;
      seq: number;
      status: string;
    }) {
      const { conversationId, runId, messageId, content, seq, status } = input;
      await db.transaction(async (tx) => {
        if (!(await lockConversation(tx, conversationId))) return;
        if ((await lockRun(tx, runId)) !== conversationId) return;
        if (content) {
          await tx
            .insert(messages)
            .values({ id: messageId, conversationId, content, seq, role: "assistant" });
        }
        const now = new Date();
        await tx
          .update(agentRuns)
          .set({ status, finishedAt: now })
          .where(eq(agentRuns.runId, runId));
        await tx
          .update(conversations)
          .set({ updatedAt: now })
          .where(eq(conversations.id, conversationId));
      });
    },
    async audit(runId: string, seq: number, tool: string, ok: boolean) {
      await db.transaction(async (tx) => {
        if (await lockRun(tx, runId))
          await tx.insert(toolCalls).values({ runId, seq, tool, ok, createdAt: new Date() });
      });
    },
  };
}

export function createAgentStore(db: Db, matches?: MatchReview) {
  return {
    find: createConversations(db).find,
    ...assistantConversations(db),
    ...boundConversations(db),
    ...peopleRecords(db, matches),
    ...conversationRows(db),
    ...turnHistory(db),
    ...turnResults(db),
  };
}
