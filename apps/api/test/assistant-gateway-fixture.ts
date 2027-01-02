import { randomUUID } from "node:crypto";
import {
  createGateway,
  delegate,
  type AssistantApi,
  type TurnDelegation,
} from "@jiaoji/agent/gateway";
import { delegationKey, type Redis } from "@jiaoji/agent/replay";
import { SseEvent, toMcpToolName, type UiDirective } from "@jiaoji/schema";
import type { AgentTool } from "@jiaoji/server";

const credential = randomUUID();
type GatewayStore = Parameters<typeof createGateway>[1];

function journal() {
  const kept = new Map<string, string>();
  const cards: UiDirective[] = [];
  let sequence = 0;
  const redis = {
    get: async (key: string) => kept.get(key) ?? null,
    set: async (key: string, value: string) => void kept.set(key, value),
    del: async (key: string) => Number(kept.delete(key)),
    async eval(_script: string, request: { arguments: string[] }) {
      const event = SseEvent.parse({ ...JSON.parse(request.arguments[0]!), id: ++sequence });
      if (event.type === "ui.directive") cards.push(event.data);
      return sequence;
    },
  } as unknown as Redis;
  return { redis, cards, revoked: (id: string) => !kept.has(delegationKey(id)) };
}

function review() {
  let ids: string[] = [];
  const store: Pick<GatewayStore, "audit" | "peopleHistory" | "rememberPeople"> = {
    audit: async () => {},
    peopleHistory: async () => ({ expected_ids: ids, require_history: ids.length > 0 }),
    async rememberPeople(_conversation: string, _user: string, _event: string, people: string[]) {
      ids = people;
    },
  };
  return { store, remembered: () => ids };
}

async function invoke(
  gateway: ReturnType<typeof createGateway>,
  runId: string,
  tool: string,
  input: object,
) {
  const response = await gateway.request("/" + tool.split(".")[0], {
    method: "POST",
    headers: {
      authorization: "Bearer " + credential,
      "x-run-id": runId,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: toMcpToolName(tool), arguments: input },
    }),
  });
  const body = (await response.json()) as { result: { content: { text: string }[] } };
  return JSON.parse(body.result.content[0]!.text) as Record<string, unknown>;
}

export function gatewayFor(api: AssistantApi, tools: AgentTool[], userId: string) {
  return async (tool: string, assistant?: TurnDelegation["assistant"], input: object = {}) => {
    const { redis, cards, revoked } = journal();
    const { store, remembered } = review();
    const runId = randomUUID(),
      conversationId = randomUUID();
    await delegate(redis, runId, { userId, conversationId, turn: 1, assistant });
    const gateway = createGateway(redis, store as GatewayStore, credential, tools, api, {
      sessionVisible: async (request) => ({
        visible:
          request.session_id === conversationId &&
          request.event_id === assistant?.event_id &&
          request.user_id === userId,
      }),
    });
    const value = await invoke(gateway, runId, tool, input);
    return { value, cards, revoked: revoked(runId), remembered: remembered() };
  };
}
