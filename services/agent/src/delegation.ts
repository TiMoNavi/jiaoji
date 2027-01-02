import { AssistantBinding, ToolOwner, UiShowSkillsArgs, Uuid } from "@jiaoji/schema";
import { delegationKey, retiredKey, turnLock, type Redis } from "./replay";

/** 委派要活得比一轮对话久（turn.ts 的 TURN_TIMEOUT_MS），否则这一轮后半段的工具全会被拒 */
const DELEGATION_SECONDS = 270;
/** 本轮代表谁；用助手的对话还带上是哪个助手 */
const delegationRecord = ToolOwner.omit({ conversation: true, activitySources: true })
  .extend({
    assistant: AssistantBinding.optional(),
    interviewAdmission: Uuid.optional(),
    expectedChart: UiShowSkillsArgs.optional(),
  })
  .strict();
export type TurnDelegation = ReturnType<typeof delegationRecord.parse>;

function encode(value: TurnDelegation) {
  return JSON.stringify(delegationRecord.parse(value));
}
const grantScript = `
if redis.call('GET',KEYS[1])~=ARGV[1] or redis.call('EXISTS',KEYS[2])==1 then return 0 end
redis.call('SET',KEYS[3],ARGV[2],'EX',ARGV[3])
return 1
`;

/** 独立工具测试可直接提供委派。正式运行只用下方核验回合锁的入口。 */
export const delegate = (redis: Redis, runId: string, value: TurnDelegation) =>
  redis.set(delegationKey(runId), encode(value), { EX: DELEGATION_SECONDS });

export async function delegateCurrentTurn(redis: Redis, runId: string, value: TurnDelegation) {
  const key = delegationKey(runId);
  const id = value.conversationId;
  const granted = await redis.eval(grantScript, {
    keys: [turnLock(id), retiredKey(id), key],
    arguments: [runId, encode(value), String(DELEGATION_SECONDS)],
  });
  if (granted !== 1) throw new Error("本轮工具委派已失效");
}
export const revoke = (redis: Redis, runId: string) => redis.del(delegationKey(runId));

/** 委派只认这轮对话核准的活动，列表和调用都不能回退到另一场默认活动。 */
export function readDelegation(value: string): TurnDelegation | undefined {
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

export function activeTurn(
  redis: Redis,
  runId: string,
  owner: TurnDelegation,
  delegated: string,
  admissionId?: string,
) {
  const current = async () => {
    const [lock, grant] = await Promise.all([
      redis.get(turnLock(owner.conversationId)),
      redis.get(delegationKey(runId)),
    ]);
    return lock === runId && grant === delegated;
  };
  // 一个回合即使并行调用两个工具，也只创建一次草稿。标记不含会话或原话。
  const claimDraft = async () =>
    (await redis.set("jiaoji:agent:draft:" + runId, "1", { NX: true, EX: DELEGATION_SECONDS })) ===
    "OK";
  return { runId, admissionId, current, claimDraft };
}
