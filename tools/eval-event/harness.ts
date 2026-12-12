/** 评测用的对话和工具：真实的 event.* 工具 + 内存数据库。回放和联调共用。 */
import { randomUUID } from "node:crypto";
import { conversations, messages, users } from "../../packages/db/src/index";
import type { Db } from "../../packages/db/src/index";
import { EventDraftView } from "../../packages/schema/src/index";
import type { EventDraftOp } from "../../packages/schema/src/index";
import { createEventService } from "../../apps/api/src/events/service";
import { createEventTools } from "../../apps/api/src/events/tools";
import { TODAY } from "./cases";

export type Owner = { userId: string; conversationId: string; turn: number };
type Propose = { applied: string[]; rejected: { field: string; reason: string }[] };

export async function startEventChat(db: Db) {
  const userId = randomUUID();
  const conversationId = randomUUID();
  await db.insert(users).values({ id: userId, displayName: "主办方", ageBand: "adult" });
  await db.insert(conversations).values({ id: conversationId, userId, module: "event" });
  const owner: Owner = { userId, conversationId, turn: 1 };
  let seq = 0;
  return {
    owner,
    async organizerSays(text: string) {
      await db.insert(messages).values({ conversationId, seq: ++seq, role: "user", content: text });
    },
    async plannerSays(text: string) {
      await db
        .insert(messages)
        .values({ conversationId, seq: ++seq, role: "assistant", content: text });
    },
  };
}

export function eventTools(db: Db) {
  const service = createEventService(db, () => TODAY);
  const tools = createEventTools(db, service, () => TODAY);
  const find = (name: string) => tools.find((entry) => entry.definition.name === name)!;
  return {
    tools,
    getDraft: async (owner: Owner) =>
      EventDraftView.parse(await find("event_get_draft").run(owner, {})),
    propose: async (owner: Owner, ops: EventDraftOp[]) =>
      (await find("event_propose").run(owner, { ops })) as Propose & { draft: EventDraftView },
  };
}
