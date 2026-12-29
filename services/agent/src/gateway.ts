import { randomUUID } from "node:crypto";
import {
  ASSISTANT_BASE_TOOLS,
  capabilityOfTool,
  contractToolName,
  UiDirective,
  type UiShowSkillsArgs,
  Uuid,
} from "@jiaoji/schema";
import type { ASSISTANT_INTERNAL, InternalApi } from "@jiaoji/schema";
import { Hono } from "hono";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { deliverToolResult, sameSecret } from "@jiaoji/server";
import type { AgentTool, ToolContext, ToolSource } from "@jiaoji/server";
import { appendEvent, delegationKey } from "./replay";
import { isInterview, interviewMaterial, type ProfileSelection } from "./interview-materials";
import type { MatchReview } from "./people-check";
import { preparePeopleTool } from "./people-tools";
import { forModel, toolSummary, toolDescription } from "./answers/tools";
import { missingPeople } from "./answers/missing";
import { chartSelection } from "./skill-charts";
import { checkInterview } from "./session-profile";
import type { Redis } from "./replay";
import type { createAgentStore } from "./store";
import { readDelegation, revoke, activeTurn, type TurnDelegation } from "./delegation";

export { delegate, delegateCurrentTurn, revoke, type TurnDelegation } from "./delegation";

export type AssistantApi = Pick<InternalApi<typeof ASSISTANT_INTERNAL>, "resolve" | "call">;

const blocked = (error: string) => ({ text: JSON.stringify({ error }), ok: false });
const delivered = (value: unknown) => ({ text: JSON.stringify(value ?? null), ok: true });

async function finishTools(request: GatewayRequest, owner: TurnDelegation, chart?: string) {
  const tools = await activeTools(request.assistants, owner);
  if (!tools.includes("match.find") || (chart && !tools.includes("ui.show_skills")))
    return blocked("本场权限已变化，请回活动重新提问。");
  // 只有抢先收回本轮委派的一次调用能交付依据。拿到原话后不能再把它写进选项、标题或查询。
  if (!request.runId || (await revoke(request.redis, request.runId)) !== 1)
    return blocked("本轮已结束，请按已核对的资料回答。");
}

/** 归助手管的工具不直接执行，交给助手服务检查授权后转发 */
async function callThroughAssistant(
  request: GatewayRequest & { assistants: AssistantApi },
  tool: AgentTool,
  { assistant, ...owner }: TurnDelegation,
  input: unknown,
) {
  if (!assistant) return blocked("这个对话不能使用这项能力");
  const { assistants, store, matches, expectedChart: expected } = request;
  const name = contractToolName(tool.namespace, tool.definition.name);
  const people = name && capabilityOfTool(name)?.name.startsWith("people.");
  const review = { id: owner.conversationId, userId: owner.userId, store, matches };
  if (name === "match.find" && expected)
    return blocked("这轮已明确要看的图表，请按本轮要求查图，不必重新找人。");
  if (name === "ui.show_skills" && assistant.purpose === "activity")
    return blocked("找人和看人需要先发布画像，活动的事现在就能问");
  if (name === "ui.show_skills") {
    const chosen = await chartSelection(request.redis, owner.conversationId, input);
    if (expected && (chosen.kind !== expected.kind || chosen.person_id !== expected.person_id))
      return blocked("图表类型或人选与本轮请求不符，请核对本轮指令或询问用户。");
    input = chosen;
  }
  const check =
    people && assistant.purpose !== "activity" && assistant.event_id
      ? await preparePeopleTool(review, assistant.event_id, name, input)
      : undefined;
  const { denied, ...result } = await assistants.call({
    ...assistant,
    owner,
    namespace: tool.namespace,
    name: tool.definition.name,
    input,
  });
  if (denied) return blocked(denied);
  if (people && !check) return blocked("当前对话不可找人");
  const proof = await check?.(result);
  const stopped = proof && (await finishTools(request, { assistant, ...owner }, proof.key));
  if (stopped) return stopped;
  const ctx = toolContext(request.redis, owner.conversationId, request.runId, proof?.key);
  return delivered(forModel(await deliverToolResult(result, ctx), proof?.conclusion));
}

const echo: AgentTool = {
  namespace: "test",
  definition: {
    name: "echo",
    description: "调用此工具确认本轮服务端委派有效。无需传入参数。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  async run(_owner, input) {
    if (input && (typeof input !== "object" || Array.isArray(input) || Object.keys(input).length)) {
      throw new Error("回声工具不接受参数");
    }
    return { ok: true, message: "本轮委派有效" };
  },
};

type GatewayRequest = {
  expectedChart?: UiShowSkillsArgs;
  interviewAdmission?: string;
  redis: Redis;
  store: ReturnType<typeof createAgentStore>;
  assistants?: AssistantApi;
  matches?: MatchReview;
  profiles?: ProfileSelection;
  namespace: string;
  exposed: AgentTool[];
  runId?: string;
};

function result(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

function toolContext(
  redis: Redis,
  conversationId: string,
  runId?: string,
  chart?: string,
): ToolContext {
  return {
    async emitUi(directive) {
      const directiveId = chart ?? randomUUID();
      const checked = UiDirective.parse({ ...directive, directive_id: directiveId });
      await appendEvent(redis, conversationId, { type: "ui.directive", data: checked }, runId);
      return directiveId;
    },
  };
}

async function activeTools(assistants: AssistantApi | undefined, owner: TurnDelegation) {
  const binding = owner.assistant;
  if (!assistants || !binding?.event_id) return [];
  const { purpose, event_id, ref } = binding;
  const { assistant } = await assistants
    .resolve({
      user_id: owner.userId,
      preset: "people",
      purpose,
      ...(binding.selected_event ? { event_id } : {}),
    })
    .catch(() => {
      throw new Error("暂时无法确认助手权限，请稍后重试");
    });
  if (!assistant.enabled || assistant.event_id !== event_id || assistant.ref !== ref) return [];
  if ((assistant.purpose ?? "people") !== (purpose ?? "people")) return [];
  if (binding.selected_event && !assistant.selected_event) return [];
  if (binding.revision && assistant.revision !== binding.revision) return [];
  return assistant.tools;
}

async function toolList(request: GatewayRequest) {
  const { redis, assistants, exposed, runId } = request;
  // LibreChat 在导入工具时还没有对话。实际执行始终另做委派和权限检查。
  if (!runId) return exposed;
  if (!Uuid.safeParse(runId).success) return [];
  const value = await redis.get(delegationKey(runId));
  if (!value) return [];
  const owner = readDelegation(value);
  if (!owner) return [];
  try {
    await verifyInterview(request, owner);
  } catch {
    return [];
  }
  if (request.namespace === "material")
    return (await isInterview(request.store, owner)) ? exposed : [];
  if (!owner.assistant)
    return exposed.filter(({ namespace, definition }) => {
      const name = contractToolName(namespace, definition.name);
      return !name || !capabilityOfTool(name);
    });
  const allowed = await activeTools(assistants, owner);
  return exposed.filter(({ namespace, definition }) => {
    const contract = contractToolName(namespace, definition.name);
    return contract && allowed.includes(contract);
  });
}

function suppliedIdentity(input: object, assistant: boolean) {
  if (assistant && ("event_id" in input || "eventId" in input || "owner" in input))
    return blocked("活动由本轮对话确定，请勿在工具参数中指定活动或调用人");
  if ("conversation" in input || "owner" in input || "activitySources" in input)
    return blocked("请使用本轮已核准的会话");
}

async function invokeTool(
  request: GatewayRequest,
  tool: AgentTool,
  owner: TurnDelegation,
  args: unknown,
  delegated: string,
) {
  const { redis, namespace, assistants, runId, interviewAdmission } = request;
  const ctx = toolContext(redis, owner.conversationId, request.runId);
  try {
    const input = args ?? {};
    const identity = typeof input === "object" && suppliedIdentity(input, !!owner.assistant);
    if (identity) return identity;
    if (namespace === "material") {
      const current = async () => (await redis.get(delegationKey(request.runId!))) === delegated;
      return delivered(await interviewMaterial(request, tool, owner, input, ctx, current));
    }
    const contract = contractToolName(namespace, tool.definition.name);
    if (contract && capabilityOfTool(contract)) {
      if (!assistants) return blocked("这个对话不能使用这项能力");
      return await callThroughAssistant({ ...request, assistants }, tool, owner, input);
    }
    if (owner.assistant) {
      const local = contract && ASSISTANT_BASE_TOOLS.includes(contract);
      if (!local || !(await activeTools(assistants, owner)).includes(contract)) {
        return blocked("这个对话不能使用这项能力");
      }
    }
    const turn = activeTurn(redis, runId!, owner, delegated, interviewAdmission);
    const context = { ...ctx, turn };
    return delivered(await tool.run(owner, input, context));
  } catch {
    // 工具的原始错误可能带有受限数据。
    if (namespace === "material")
      return blocked("请在本人画像访谈里核对勾选的材料，处理完成后再试，或继续手填。");
  }
}

async function verifyInterview(request: GatewayRequest, owner: TurnDelegation) {
  if (!owner.interviewAdmission) return;
  await checkInterview(
    {
      store: request.store,
      profiles: request.profiles,
      id: owner.conversationId,
      userId: owner.userId,
    },
    owner.interviewAdmission,
  );
}

async function runAuthorized(
  request: GatewayRequest,
  tool: AgentTool,
  owner: TurnDelegation,
  args: unknown,
  delegated: string,
) {
  const { interviewAdmission, expectedChart, ...actor } = owner;
  if (!interviewAdmission)
    return invokeTool({ ...request, expectedChart }, tool, actor, args, delegated);
  try {
    await verifyInterview(request, owner);
    const output = await invokeTool(
      { ...request, interviewAdmission },
      tool,
      actor,
      args,
      delegated,
    );
    await verifyInterview(request, owner);
    return output;
  } catch {
    return blocked("访谈权限已变化，请回到本场活动重新打开画像");
  }
}

async function callTool(request: GatewayRequest, name: string, args: unknown) {
  const { exposed, redis, runId, namespace, store } = request;
  const tool = exposed.find((entry) => entry.definition.name === name);
  if (!tool) return result("不存在此工具", true);
  const delegated =
    runId && Uuid.safeParse(runId).success ? await redis.get(delegationKey(runId)) : null;
  const owner = delegated && readDelegation(delegated);
  if (!owner || !runId || !delegated) return result("本轮委派无效或已过期", true);
  const callId = randomUUID();
  const auditName =
    tool.auditName ??
    contractToolName(namespace, tool.definition.name) ??
    `${namespace}.${tool.definition.name}`;
  const seq = await appendEvent(
    redis,
    owner.conversationId,
    {
      type: "tool.started",
      data: { call_id: callId, tool: auditName, summary: toolSummary(auditName) },
    },
    runId,
  );
  const output = await runAuthorized(request, tool, owner, args, delegated);
  // 工具返回的业务拒绝仍可供模型解释，但不能视作已读到人物或日程的依据。
  const ok = output?.ok === true && !JSON.parse(output.text)?.error;
  await store.audit(runId, seq, auditName, ok);
  await appendEvent(
    redis,
    owner.conversationId,
    {
      type: "tool.finished",
      missingPeople: missingPeople(auditName, output),
      data: { call_id: callId, tool: auditName, ok, summary: toolSummary(auditName, ok) },
    },
    runId,
  );
  return output === undefined ? result("工具调用失败", true) : result(output.text, !output.ok);
}

async function serveTools(request: GatewayRequest, raw: Request) {
  const { namespace } = request;
  const server = new Server(
    { name: `jiaoji-${namespace}`, version: "0.1.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: (await toolList(request)).map(toolDescription),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) =>
    callTool(request, params.name, params.arguments),
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(raw);
  } finally {
    await server.close();
  }
}

export function createGateway(
  redis: Redis,
  store: ReturnType<typeof createAgentStore>,
  secret: string,
  tools: ToolSource = [],
  /** 正式环境总是接入。测试缺少助手服务时，活动助手的委派必须拒绝。 */
  assistants?: AssistantApi,
  matches?: MatchReview,
  profiles?: ProfileSelection,
) {
  const gateway = new Hono();
  const load = typeof tools === "function" ? tools : async () => tools;
  gateway.post("/:namespace", async (c) => {
    if (!sameSecret(c.req.header("authorization"), `Bearer ${secret}`)) {
      return c.json({ error: "未授权的 MCP 服务" }, 401);
    }
    const namespace = c.req.param("namespace");
    const exposed = [echo, ...(await load())].filter((tool) => tool.namespace === namespace);
    if (exposed.length === 0) return c.notFound();
    const runId = c.req.header("x-run-id");
    return serveTools(
      { redis, store, assistants, matches, profiles, namespace, exposed, runId },
      c.req.raw,
    );
  });
  return gateway;
}
