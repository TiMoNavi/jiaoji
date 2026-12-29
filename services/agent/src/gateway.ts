import { randomUUID } from "node:crypto";
import {
  ASSISTANT_BASE_TOOLS,
  AssistantBinding,
  ToolOwner,
  capabilityOfTool,
  contractToolName,
  UiDirective,
  UiShowSkillsArgs,
  Uuid,
} from "@jiaoji/schema";
import type { ASSISTANT_INTERNAL, InternalApi } from "@jiaoji/schema";
import { Hono } from "hono";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { deliverToolResult, sameSecret } from "@jiaoji/server";
import type { AgentTool, Delegation, ToolContext, ToolSource } from "@jiaoji/server";
import { appendEvent, delegationKey, retiredKey, turnLock } from "./replay";
import { isInterview, interviewMaterial, type ProfileSelection } from "./interview-materials";
import type { MatchReview } from "./people-check";
import { preparePeopleTool } from "./people-tools";
import { forModel, toolSummary, toolDescription } from "./answers/tools";
import { missingPeople } from "./answers/missing";
import { chartSelection } from "./skill-charts";
import { checkInterview } from "./session-profile";
import type { Redis } from "./replay";
import type { createAgentStore } from "./store";

/** 委派要活得比一轮对话久（turn.ts 的 TURN_TIMEOUT_MS），否则这一轮后半段的工具全会被拒 */
const DELEGATION_SECONDS = 270;
/** 本轮代表谁；用助手的对话还带上是哪个助手 */
export type TurnDelegation = Delegation & {
  assistant?: AssistantBinding;
  interviewAdmission?: string;
  expectedChart?: UiShowSkillsArgs;
};
const grantScript = `
if redis.call('GET',KEYS[1])~=ARGV[1] or redis.call('EXISTS',KEYS[2])==1 then return 0 end
redis.call('SET',KEYS[3],ARGV[2],'EX',ARGV[3])
return 1
`;

/** 独立工具测试可直接提供委派。正式运行只用下方核验回合锁的入口。 */
export const delegate = (redis: Redis, runId: string, value: TurnDelegation) =>
  redis.set(delegationKey(runId), JSON.stringify(value), { EX: DELEGATION_SECONDS });

export async function delegateCurrentTurn(redis: Redis, runId: string, value: TurnDelegation) {
  const key = delegationKey(runId);
  const id = value.conversationId;
  const granted = await redis.eval(grantScript, {
    keys: [turnLock(id), retiredKey(id), key],
    arguments: [runId, JSON.stringify(value), String(DELEGATION_SECONDS)],
  });
  if (granted !== 1) throw new Error("本轮工具委派已失效");
}
export const revoke = (redis: Redis, runId: string) => redis.del(delegationKey(runId));

const delegationRecord = ToolOwner.extend({
  assistant: AssistantBinding.optional(),
  interviewAdmission: Uuid.optional(),
  expectedChart: UiShowSkillsArgs.optional(),
});

/** 委派只认这轮对话核准的活动，列表和调用都不能回退到另一场默认活动。 */
function readDelegation(value: string): TurnDelegation | undefined {
  let data: unknown;
  try {
    data = JSON.parse(value);
  } catch {
    return;
  }
  const record = delegationRecord.safeParse(data);
  if (!record.success) return;
  const { assistant, eventId } = record.data;
  if (!assistant) return eventId === undefined ? record.data : undefined;
  if (record.data.interviewAdmission || (assistant.selected_event && !assistant.revision)) return;
  if (!assistant.event_id || (eventId !== undefined && eventId !== assistant.event_id)) return;
  return { ...record.data, eventId: assistant.event_id };
}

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
  if (
    binding.selected_event &&
    (!assistant.selected_event || assistant.revision !== binding.revision)
  )
    return [];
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
  if (!owner.assistant) return exposed;
  const allowed = await activeTools(assistants, owner);
  return exposed.filter(({ namespace, definition }) => {
    const contract = contractToolName(namespace, definition.name);
    return contract && allowed.includes(contract);
  });
}

async function invokeTool(
  request: GatewayRequest,
  tool: AgentTool,
  owner: TurnDelegation,
  args: unknown,
  delegated: string,
) {
  const { redis, namespace, assistants } = request;
  const ctx = toolContext(redis, owner.conversationId, request.runId);
  try {
    const input = args ?? {};
    if (namespace === "material") {
      const current = async () => (await redis.get(delegationKey(request.runId!))) === delegated;
      return delivered(await interviewMaterial(request, tool, owner, input, ctx, current));
    }
    if (
      owner.assistant &&
      typeof input === "object" &&
      ("event_id" in input || "eventId" in input || "owner" in input)
    )
      return blocked("活动由本轮对话确定，请勿在工具参数中指定活动或调用人");
    const contract = contractToolName(namespace, tool.definition.name);
    const governed = assistants && contract && capabilityOfTool(contract);
    if (governed) {
      return await callThroughAssistant({ ...request, assistants }, tool, owner, input);
    }
    if (owner.assistant) {
      const local = contract && ASSISTANT_BASE_TOOLS.includes(contract);
      if (!local || !(await activeTools(assistants, owner)).includes(contract)) {
        return blocked("这个对话不能使用这项能力");
      }
    }
    return delivered(await tool.run(owner, input, ctx));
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
    const output = await invokeTool(request, tool, actor, args, delegated);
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
