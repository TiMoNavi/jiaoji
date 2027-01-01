/** 新旧两版对话盲评。评的模型不知道哪份是新的，左右顺序打乱。 */
import { readFileSync } from "node:fs";
import { draftJson } from "../../packages/server/src/json-draft";

type Saved = {
  results: { id: string; topic: string; turns: { say: string; look?: string; shown: string }[] }[];
};
const [before, after] = process.argv
  .slice(2)
  .map((file) => JSON.parse(readFileSync(file, "utf8")) as Saved);
if (!before || !after) throw new Error("用法：judge.ts 旧.json 新.json");
const usage = { prompt: 0, completion: 0 };
const options = {
  key: process.env.DEEPSEEK_API_KEY!,
  baseUrl: "https://api.deepseek.com/v1",
  model: "deepseek-flash",
  onUsage: (item: { prompt: number; completion: number }) => {
    usage.prompt += item.prompt;
    usage.completion += item.completion;
  },
};
const system = `你在比较活动现场助手的两份对话，用户的话相同，助手的回答不同。站在用户的角度，分别判断三件事谁更好：
answered 有没有回答到点子上；human 像不像一个熟悉活动的朋友在说话；overall 你更愿意继续和谁聊。
look 是这一轮要特别留意的事。不因为更长就觉得更好，啰嗦要扣分。
只输出 JSON：{"answered":"左|右|平","human":"左|右|平","overall":"左|右|平","why":"一句话"}`;
const score = { answered: [0, 0, 0], human: [0, 0, 0], overall: [0, 0, 0] };
const lines = await Promise.all(
  before.results.map(async ({ id, topic, turns }, index) => {
    const other = after.results.find((item) => item.id === id)!;
    const pairs = [turns, other.turns];
    if (index % 2) pairs.reverse();
    const side = (list: typeof turns) =>
      list.map(({ say, look, shown }) => ({ 用户: say, look, 助手: shown }));
    const input = { topic, 左: side(pairs[0]!), 右: side(pairs[1]!) };
    const reply = (await draftJson(
      options,
      { id: "judge", system, input, thinking: true, tokens: 4000 },
      AbortSignal.timeout(60_000),
    )) as Record<string, string>;
    for (const key of ["answered", "human", "overall"] as const) {
      const fresh = index % 2 ? "左" : "右";
      score[key][reply[key] === "平" ? 2 : reply[key] === fresh ? 0 : 1]!++;
    }
    return `${topic}：${reply.overall === "平" ? "平" : reply.overall === (index % 2 ? "左" : "右") ? "新" : "旧"}，${reply.why}`;
  }),
);
console.info(lines.join("\n"));
for (const [key, [fresh, old, same]] of Object.entries(score))
  console.info(key, `新 ${fresh} 旧 ${old} 平 ${same}`);
console.info(`按高峰价不超过 ${((usage.prompt * 2 + usage.completion * 8) / 1e6).toFixed(4)} 元`);
