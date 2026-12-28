import { SkillChartRef, UiShowSkillsArgs, type UiDirective, type SseEvent } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { eventsAfter, type Redis } from "./replay";
import { cardUsers } from "./people-check";
import { authorizeChart, type Session } from "./session";

function expired(): never {
  throw new AppError("forbidden", "找不到本次对话里对应的卡片，请重新提问");
}

// 以真正进入这段对话的指令为准。服务端候选池和浏览过但未展示给用户的人都不参与位置换算。
async function scan(
  redis: Redis,
  id: string,
  visit: (directive: UiDirective, event: SseEvent) => void,
  after = 0,
) {
  let cursor = after;
  // replay.ts 的流最多保留 2048 条，每次取 128 条。
  for (let batch = 0; batch < 16; batch++) {
    const events = await eventsAfter(redis, id, cursor);
    for (const event of events) {
      if (event.id <= cursor) continue;
      if (after && (event.type === "message.started" || event.type === "message.done")) expired();
      if (event.type === "ui.directive") visit(event.data, event);
    }
    if (events.length < 128) return;
    cursor = events.at(-1)!.id;
  }
}

// 一段会话同一时间只有一轮持锁写入。只认本轮开始后真正写入事件流的图表指令。
export async function currentCharts(redis: Redis, id: string, eventId: string, after: number) {
  if (!Number.isSafeInteger(after) || after <= 0) expired();
  const result: { ref: SkillChartRef; event: SseEvent }[] = [];
  await scan(
    redis,
    id,
    (directive, event) => {
      if (directive.tool !== "ui.show_skills") return;
      const ref = directive.args;
      if (ref.event_id === eventId && ref.conversation_id === id) result.push({ ref, event });
    },
    after,
  );
  return result;
}

// 上下文只保存对话正文。后续轮次按简卡序号定位，不能把成员自行填写的文字拼进系统指令。
export async function recentTargets(redis: Redis, id: string, question: string) {
  let latest:
    | {
        event: SseEvent;
        content: string;
        entries: { id: string; position: number; named: boolean }[];
      }
    | undefined;
  await scan(redis, id, (card, event) => {
    if (card.tool !== "ui.show_people") return;
    const entries = card.args.people.map(({ id, name }, index) => ({
      position: index + 1,
      id,
      named:
        name.length > 1
          ? question.includes(name)
          : Boolean(name && !/[你我他她您]/u.test(name) && question.includes(name + "的")),
    }));
    latest = {
      entries,
      event,
      content:
        "最近一批已展示简卡，编号只供调用工具，不能在正文中复述。named 表示问题中含此人的名字，同名或目标不清先询问序号。" +
        JSON.stringify(entries),
    };
  });
  return latest;
}

export async function chartSelection(redis: Redis, id: string, input: unknown) {
  const choice = UiShowSkillsArgs.parse(input);
  const { position, kind } = choice;
  if (kind === "event") return choice;
  let person_id: string | undefined;
  await scan(redis, id, (card) => {
    if (position && card.tool === "ui.show_people") person_id = card.args.people[position - 1]?.id;
    if (
      choice.person_id &&
      card.tool !== "ui.show_skills" &&
      cardUsers(card).includes(choice.person_id)
    )
      person_id = choice.person_id;
  });
  if (!person_id) return expired();
  return { kind, person_id };
}

async function issued(redis: Redis, chart: SkillChartRef) {
  let found = false;
  await scan(redis, chart.conversation_id, (card) => {
    if (card.tool !== "ui.show_skills") return;
    const { args } = card;
    if (
      args.event_id === chart.event_id &&
      args.conversation_id === chart.conversation_id &&
      args.kind === chart.kind &&
      args.person_id === chart.person_id
    )
      found = true;
  }).catch(() => {
    throw new AppError("unavailable", "暂时无法核对图表记录，请稍后重试");
  });
  if (!found) expired();
}

export async function readChart(session: Session, redis: Redis, body: unknown) {
  const parsed = SkillChartRef.safeParse(body);
  if (!parsed.success || parsed.data.conversation_id !== session.id)
    throw new AppError("validation_failed", "图表和对话不一致，请从原对话重新打开");
  const { matches, userId } = session;
  if (!matches?.skillChart) throw new AppError("unavailable", "图表暂时无法使用，请稍后重试");
  const chart = parsed.data;
  await authorizeChart(session, chart);
  await issued(redis, chart);
  const result = await matches.skillChart({ user_id: userId, chart }).catch((error) => {
    if (error instanceof AppError && ["forbidden", "conflict", "not_found"].includes(error.code))
      throw new AppError("forbidden", "图表已收起，请核对本场名单权限或重新找人");
    throw new AppError("unavailable", "暂时无法核对图表，请稍后重试");
  });
  await authorizeChart(session, chart);
  if (
    result.kind !== chart.kind ||
    (chart.person_id && result.people.at(-1)?.id !== chart.person_id) ||
    result.people.some((person) => person.self !== (person.id === userId))
  )
    expired();
  return result;
}
