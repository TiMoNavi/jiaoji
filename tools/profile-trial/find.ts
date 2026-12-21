/**
 * 找人的一次真实试跑（真实 LibreChat + DeepSeek，成员是 MATCH_SEED_FILE 里的虚构人物）：
 * 说出此刻的需要 → AI 追问或直接 match.find → 简卡 → 点开某个人 → 追问“为什么是 TA”。
 *
 *   MATCH_SEED_FILE=<虚构成员 JSON> 启动 API 后：
 *   node --env-file=<主仓库>/infra/.env --env-file=infra/.local/runtime.env --import tsx tools/profile-trial/find.ts
 *
 * 成员是真实发布的画像时，设 FIND_INVITE=<活动邀请码>（和成员同一场），FIND_NEEDS 用 | 分隔多条需求。
 * 输出每一轮的工具调用、界面指令（简卡）和回复，并检查：卡片里有没有联系方式、理由有没有原文摘录。
 */
import { Session, addContact, signUp, turn } from "./run";

const { s } = await signUp("找人试跑者", 1995, process.env.FIND_INVITE);
await addContact(s, "finder");
const conversationId = crypto.randomUUID();
const say = async (text: string) => {
  console.info(`\n【我】${text}`);
  const events = await turn(s, conversationId, text, false, "people");
  const tools = events
    .filter((e) => e.type === "tool.started" || e.type === "tool.finished")
    .map((e) => `${e.type}:${e.data?.name ?? ""}`);
  const ui = events.filter((e) => e.type === "ui.directive" || e.type === "ui");
  const reply = events
    .filter((e) => e.type === "message.delta" || e.type === "message.done")
    .map((e) => e.data?.text ?? e.data?.delta ?? "")
    .join("");
  console.info("工具:", tools.join(" → ") || "（无）");
  console.info("界面指令:", JSON.stringify(ui.map((e) => e.data)).slice(0, 1800) || "（无）");
  console.info("回复:", reply.slice(0, 600));
  const errors = events.filter((e) => e.type === "run.error");
  if (errors.length)
    console.info("run.error:", JSON.stringify(errors.map((e) => e.data)).slice(0, 400));
  return events;
};
void Session;
const needs = (process.env.FIND_NEEDS ?? "").split("|").filter(Boolean);
if (needs.length) {
  for (const n of needs) await say(n);
  await say("第一个人能详细说说吗？为什么是 TA？");
} else {
  await say(
    "我想做一个手机上能玩的 AR 小项目，现在缺一个懂 Unity 和头显开发的人，最好还有人能帮我判断技术路线靠不靠谱。",
  );
  await say("就是这周末的黑客松，我一个人，会写前端，三维这块是空白。");
  await say("第一个人能详细说说吗？为什么是 TA？");
}
