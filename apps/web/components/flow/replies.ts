import type { Match, Reply } from "./answer";
import { everyone } from "./profile-data";

/* 原型里没有接真模型，这些回答是写好的。每一句只用对方画像里公开的内容。 */

const who = (id: string, why: string): Match => ({
  data: everyone.find((p) => p.id === id) ?? everyone[0],
  why,
});

export function opener({ data }: Match) {
  return data.story
    ? `你好，看到你在做「${data.story.title}」，现在最缺哪一块？`
    : "你好，想认识一下，聊聊你现在在做的事？";
}

export const HELLO: Reply = {
  text: "现场现在有 236 人。先给你看几位这会儿可能用得上的。",
  people: [
    who("chenxu", "帮你把大模型接进产品"),
    who("zhixia", "帮你约 5 个人做用户访谈"),
    who("zhouye", "帮你当晚把项目部署上线"),
    who("xiaoman", "两天内把想法做成能点的界面"),
    who("tangke", "给演示加上让人停下来的动效"),
    who("yizhou", "帮你把数据表设计清楚"),
  ],
};

export const ASKS: { text: string; reply: Reply }[] = [
  {
    text: "直接告诉我最该认识谁",
    reply: {
      text: "先认识陈序。TA 能帮你把大模型接进产品，自己正缺能做界面的搭档。",
      pick: [
        who("chenxu", "帮你把大模型接进产品"),
        who("xiaoman", "两天内把想法做成能点的界面"),
        who("zhouye", "从后端到页面一个人接下来"),
      ],
    },
  },
  {
    text: "找个能把想法做出来的开发者",
    reply: {
      text: "能动手做的有这几位。周野排第一，从后端到页面一个人就能接下来。",
      people: [
        who("zhouye", "从后端到页面一个人接下来"),
        who("xiaoman", "两天内把想法做成能点的界面"),
        who("yizhou", "帮你把数据表设计清楚"),
        who("chenxu", "帮你把大模型接进产品"),
      ],
      next: ["帮我给周野起个开场白"],
    },
  },
  {
    text: "有没有审美好的设计师",
    reply: {
      text: "这三位对“好不好看、好不好用”很上心。",
      people: [
        who("zhixia", "一小时把使用流程画清楚"),
        who("tangke", "给演示加上让人停下来的动效"),
        who("xiaoman", "帮你看页面哪里别扭"),
      ],
      next: ["帮我给许知夏起个开场白"],
    },
  },
  {
    text: "想认识懂 AI 的人",
    reply: {
      text: "最值得先聊的是陈序，Agent 跑到一半停了这种问题可以直接问 TA。",
      pick: [
        who("chenxu", "排查 Agent 为什么跑到一半停了"),
        who("xiaoman", "正想找 AI 应用方向的搭档"),
      ],
    },
  },
  {
    text: "谁能借我点现成的东西",
    reply: {
      text: "这几位手上有能直接拿去用的东西。",
      people: [
        who("yizhou", "活动期间借你一台测试服务器"),
        who("zhixia", "一套可以直接用的 Figma 组件"),
        who("chenxu", "一套现成的调用和重试代码"),
        who("tangke", "一批自己录的城市声音素材"),
      ],
    },
  },
];
