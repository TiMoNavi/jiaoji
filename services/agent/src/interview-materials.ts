import {
  materialFetchLink,
  materialList,
  materialRead,
  toMcpToolName,
  type InternalApi,
  type PROFILE_INTERNAL,
  type MaterialSummary,
} from "@jiaoji/schema";
import type { AgentTool, ToolContext } from "@jiaoji/server";
import type { TurnDelegation } from "./gateway";
import type { createAgentStore } from "./store";

export type ProfileSelection = Pick<InternalApi<typeof PROFILE_INTERNAL>, "interviewSelection">;
type Request = {
  profiles?: ProfileSelection;
  exposed: AgentTool[];
  store: Pick<ReturnType<typeof createAgentStore>, "find">;
};

function interview(store: Request["store"], owner: TurnDelegation) {
  if (!owner.assistant) return store.find(owner.userId, owner.conversationId, "profile");
}

export async function isInterview(store: Request["store"], owner: TurnDelegation) {
  return !!(await interview(store, owner));
}

function denied(): never {
  throw new Error("访谈材料不可用");
}

// 文字工具不得在授权复验前把结果旁路发给页面。
const noUi: ToolContext = { emitUi: async () => denied() };
const listed = toMcpToolName(materialList.name);
const read = toMcpToolName(materialRead.name);
const fetchLink = toMcpToolName(materialFetchLink.name);

function inventory(request: Request, owner: TurnDelegation, eventId: string | null) {
  const source = request.exposed.find((tool) => tool.definition.name === listed);
  const { profiles } = request;
  if (!source || !profiles) return denied();
  const selection = async () => {
    const { material_ids, event } = await profiles.interviewSelection({
      user_id: owner.userId,
      ...(eventId ? { event_id: eventId } : {}),
    });
    if (eventId && event?.id !== eventId) denied();
    return material_ids;
  };
  return async () => {
    const before = await selection();
    const { items } = materialList.output.parse(await source.run(owner, {}, noUi));
    const after = await selection();
    const selected = items.filter(
      (item) =>
        item.status !== "withdrawn" &&
        (item.kind === "photo" || (before.includes(item.id) && after.includes(item.id))),
    );
    const ready = selected.filter((item) => item.kind !== "photo" && item.status === "ready");
    return { selected, ready, items };
  };
}
type Inventory = ReturnType<typeof inventory>;

function readable(items: MaterialSummary[], id: string) {
  if (!items.some((item) => item.id === id)) denied();
}

async function readMaterial(
  load: Inventory,
  owner: TurnDelegation,
  tool: AgentTool,
  input: unknown,
) {
  const args = materialRead.input.parse(input);
  const id = args.id.toLowerCase();
  readable((await load()).ready, id);
  const response = materialRead.output.parse(await tool.run(owner, { ...args, id }, noUi));
  if (response.id !== id) denied();
  readable((await load()).ready, id);
  return response;
}

/** 预览没有材料编号。同地址有未选或失效的记录时无法判断来源，拒收预览。 */
function checkedLinks(list: Awaited<ReturnType<Inventory>>, url: string, preview: boolean) {
  const links = list.ready.filter((item) => item.kind === "link" && item.url === url);
  if (!links.length) denied();
  if (preview && list.items.some((item) => item.url === url && !links.includes(item))) denied();
  return links;
}

async function readLink(load: Inventory, owner: TurnDelegation, tool: AgentTool, input: unknown) {
  const args = materialFetchLink.input.parse(input);
  const preview = args.purpose === "preview";
  const before = checkedLinks(await load(), args.url, preview);
  const response = materialFetchLink.output.parse(await tool.run(owner, args, noUi));
  const after = checkedLinks(await load(), args.url, preview);
  if (!response.ok) return { ...response, message: "暂时无法读取此链接，请稍后重试或手填。" };
  if (response.purpose !== args.purpose || response.url !== args.url) denied();
  const common = before.filter((item) => after.some((other) => item.id === other.id));
  if (!common.length) denied();
  if (response.purpose === "read") readable(common, response.material_id);
  return response;
}

async function textTool(
  request: Request,
  owner: TurnDelegation,
  tool: AgentTool,
  input: unknown,
  eventId: string | null,
) {
  const load = inventory(request, owner, eventId);
  switch (tool.definition.name) {
    case listed:
      return { items: (await load()).selected };
    case read:
      return readMaterial(load, owner, tool, input);
    case fetchLink:
      return readLink(load, owner, tool, input);
    default:
      return denied();
  }
}

/** 照片走本人单独确认的路径。读取前、展示确认卡前、交付工具结果前都要核对会话与当前回合。 */
export async function interviewMaterial(
  request: Request,
  tool: AgentTool,
  owner: TurnDelegation,
  input: unknown,
  ctx: ToolContext,
  current: () => Promise<boolean>,
) {
  const read = async () => {
    const row = await interview(request.store, owner);
    if (!row || !(await current())) denied();
    return row.eventId;
  };
  const eventId = await read();
  const check = async () => {
    if ((await read()) !== eventId) denied();
  };
  const photo = ["material_request_avatar", "material_describe_photo"].includes(
    tool.definition.name,
  );
  const result = photo
    ? await tool.run(owner, input, {
        async emitUi(directive) {
          await check();
          return ctx.emitUi(directive);
        },
      })
    : await textTool(request, owner, tool, input, eventId);
  await check();
  return result;
}
