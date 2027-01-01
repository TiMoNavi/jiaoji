/** 好友申请的真模型评测：虚构双方，写完再核对，和线上同一套提示词和规则。 */
import { application } from "../../services/agent/src/drafts/application";
import { complete } from "../../services/agent/src/drafts/model";
import { accept, readVerdict } from "../../services/agent/src/verdict";

const usage = { prompt: 0, completion: 0 };
const options = {
  env: process.env,
  authenticate: async () => null,
  redis: { eval: async () => 1 },
  onUsage: (item: { prompt: number; completion: number }) => {
    usage.prompt += item.prompt;
    usage.completion += item.completion;
  },
};
const id = "00000000-0000-4000-8000-000000000001";
type Pair = { mine: string; theirs: string; need?: string; by?: "mine" | "theirs" };
const pairs: Pair[] = [
  {
    mine: "我在做一个校园导览小程序",
    theirs: "我给美术馆做过室内导览",
    need: "想找人帮忙看看导览路线怎么设计",
    by: "mine",
  },
  {
    mine: "我用 Unity 做过两个混合现实小游戏",
    theirs: "我给混合现实展览设计过手势交互，观众不用看说明就能上手",
  },
  {
    mine: "我写了两年小程序，上线过一个社团报名小程序",
    theirs: "我在筹备一个读书社",
    need: "想找人做一个报名用的小程序",
    by: "theirs",
  },
  { mine: "周末常去爬山", theirs: "最喜欢走没人的小路" },
  {
    mine: "我参与了一个智能垃圾桶项目，负责拍视频和上台讲解",
    theirs: "我做过木工，给学校的展览设计过展架",
  },
  {
    mine: "我在准备第一次用户访谈",
    theirs: "我做过校园里的用户访谈，聊了二十多位同学",
    need: "想知道访谈提纲怎么写",
    by: "mine",
  },
  { mine: "爱玩德式桌游，家里有三十多盒", theirs: "对桌游设计感兴趣，还没动手做过" },
];
const lines = await Promise.all(
  pairs.flatMap((pair) =>
    [0, 1].map(async (variant) => {
      const { by, need } = pair;
      const item = {
        id: "t_1",
        label: "话题",
        mine: by === "mine" ? need! : pair.mine,
        theirs: by === "theirs" ? need! : pair.theirs,
        ...(by ? { need_by: by } : {}),
      };
      const plain = { id: "t_0", label: "先认识一下", mine: pair.mine, theirs: pair.theirs };
      const source = {
        mine: [pair.mine],
        theirs: [pair.theirs],
        revision: "r1",
        topics: {
          revision: "r1",
          automatic: by === "mine" ? "t_1" : null,
          items: by ? [item, plain] : [item],
        },
      };
      const task = application(options as never, id, {
        event_id: id,
        target_id: id.replace(/1$/, "2"),
        topic: "t_1",
        revision: "r1",
        variant,
      } as never);
      const { prompt, review, check } = task.prepare(source);
      const signal = AbortSignal.timeout(30_000);
      const first = await complete(options as never, task, prompt, signal);
      try {
        const { skill, prompt: material, problem } = review!(first)!;
        const verdict = readVerdict(
          await complete(options as never, { ...task, skill }, material, signal),
        );
        const text = (first as { message: string }).message;
        const kept = accept(verdict, text, problem);
        const final = check(kept ? first : { message: (verdict as { reply: string }).reply }) as {
          message: string;
        };
        return (
          (variant
            ? "  换一版："
            : "我：" +
              pair.mine +
              "｜对方：" +
              pair.theirs +
              (need ? "｜" + by + "需要：" + need : "") +
              "\n  ") +
          final.message +
          (kept ? "" : "\n    （核对改过，原来是：" + text + "）")
        );
      } catch (error) {
        return "  ✗ " + JSON.stringify(first) + " " + String(error).slice(0, 200);
      }
    }),
  ),
);
console.info(lines.join("\n"));
console.info(`按高峰价不超过 ${((usage.prompt * 2 + usage.completion * 8) / 1e6).toFixed(4)} 元`);
