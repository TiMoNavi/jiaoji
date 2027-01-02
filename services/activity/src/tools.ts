/** 现场工具共享入场核验、声明授权和联系方式遮蔽。每个板块只提供可读字段。 */
import {
  ACTIVITY_TOOLS,
  activityOrganizer,
  type EVENT_INTERNAL,
  type SIGNUP_INTERNAL,
  type InternalApi,
} from "@jiaoji/schema";
import {
  agentTool,
  AppError,
  spokenTime,
  redactContacts,
  redactMaterial,
  type AgentTool,
  type Delegation,
} from "@jiaoji/server";
import { answerActivity, offered } from "./assistant-data";
import type { createActivityService } from "./service";

/** 工具结果会进模型：不管哪个字段带了联系方式都先遮掉，时间写成能直接说的中文 */
function forModel<T>(value: T): T {
  if (typeof value === "string") return redactContacts(redactMaterial(value)).text as T;
  if (Array.isArray(value)) return value.map(forModel) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        // 编号里的数字会被误当成号码
        if (key === "id") return [key, item];
        const time = key === "now" || key === "at" || key.endsWith("_at");
        return [key, time && typeof item === "string" ? spokenTime(item) : forModel(item)];
      }),
    ) as T;
  }
  return value;
}

type SignupChecks = Pick<InternalApi<typeof SIGNUP_INTERNAL>, "matchEvent"> &
  Partial<Pick<InternalApi<typeof SIGNUP_INTERNAL>, "standing">>;

async function toolEvent(signups: SignupChecks, { userId, eventId }: Delegation) {
  if (eventId === undefined) return (await signups.matchEvent({ user_id: userId })).event_id;
  // 旧服务缺少按场核验能力时，不能借用默认活动的名单和日程。
  const current = await signups.standing?.({
    user_id: userId,
    event_id: eventId,
    verify_event: true,
  });
  const proof = current?.standing?.event;
  if (!proof || proof.id !== eventId || proof.ended !== false || !proof.admission_id) return null;
  return proof.id;
}

export function createActivityTools(
  events: Pick<InternalApi<typeof EVENT_INTERNAL>, "hosts">,
  signups: SignupChecks,
  activity: Pick<ReturnType<typeof createActivityService>, "list">,
  clock: () => Date,
): AgentTool[] {
  const contracts = ACTIVITY_TOOLS.filter(
    (contract) => contract === activityOrganizer || offered(contract),
  );
  return contracts.map((contract) =>
    agentTool(contract, async (owner: Delegation, raw) => {
      const { userId, activitySources: sources } = owner;
      try {
        const eventId = await toolEvent(signups, owner);
        if (!eventId) return { error: "用户现在没有参加活动" };
        const input = contract.input.parse(raw ?? {});
        if (contract === activityOrganizer) {
          const hosts = await events.hosts({ user_id: userId, event_id: eventId });
          return forModel(contract.output.parse(hosts));
        }
        const { items, role } = await activity.list(userId, eventId, "assistant");
        const answer = answerActivity({
          items,
          sources,
          contract,
          input,
          now: clock(),
          organizer: role === "organizer",
        });
        return forModel(contract.output.parse(answer));
      } catch (error) {
        if (error instanceof AppError) return { error: forModel(error.message) };
        throw error;
      }
    }),
  );
}
