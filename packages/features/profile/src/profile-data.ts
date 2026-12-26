"use client";

import type { ProfileData as ProfileDocument } from "@jiaoji/schema";
import { people } from "@jiaoji/web-kit/lib/people";
import type { Intro } from "@jiaoji/web-kit/components/flow/store";

/*
 * 一份画像只有这一种数据形状。右侧画布、完整画像页、推荐里的简卡、发布后的卡片都读它。
 * 联系方式不在里面。
 */

export type Profile = {
  opening?: string;
  story?: { title: string; text: string };
  offers?: string[];
  seeking?: string;
  life?: string;
  /** 本人放上来的图片（只在这个浏览器会话里看得到） */
  works?: { name: string; url: string }[];
};

export type ProfileData = Profile & {
  id: string;
  name: string;
  role: string;
  avatar?: string;
  tags: string[];
  /** 这位访问者看得到的联系方式。自己预览时是全部，每条带着受众 */
  contacts?: { kind: string; label: string; value: string; audience?: string }[];
};

export function profileProgress(p: Profile) {
  const hasText = (value: unknown) => typeof value === "string" && value.trim().length > 0;
  const filled = [
    hasText(p.opening),
    hasText(p.story?.title) || hasText(p.story?.text),
    p.offers?.some(hasText) ?? false,
    hasText(p.seeking),
    hasText(p.life),
  ].filter(Boolean).length;
  return Math.round(30 + (filled / 5) * 70);
}

export function myProfile(intro: Intro, profile: Profile): ProfileData {
  return {
    ...profile,
    id: "me",
    name: intro.name,
    role: intro.role,
    tags: [...intro.skills, ...intro.interests],
  };
}

/** 分享图和链接只用服务端按未登录访客裁剪的本次发布版。 */
export function publicShareCard(profile: ProfileDocument | null) {
  if (!profile?.owner.handle || profile.meta.view !== "anyone") return null;
  const visible = new Set(
    profile.layout.blocks.flatMap((block) => (block.hidden ? [] : block.factIds)),
  );
  const facts = profile.facts.filter(
    (fact) =>
      visible.has(fact.id) &&
      fact.status === "confirmed" &&
      fact.audience === "public" &&
      fact.eventId === null,
  );
  const headline = facts.find((fact) => fact.block === "cover")?.data.headline;
  const tags = facts.flatMap(({ block, data }) =>
    block === "about" && data.kind === "tags" && Array.isArray(data.tags)
      ? data.tags.filter((tag): tag is string => typeof tag === "string")
      : [],
  );
  const offers = facts
    .filter((fact) => fact.block === "offers")
    .map((fact) => fact.data.title)
    .filter((title): title is string => typeof title === "string" && Boolean(title.trim()));
  const data: ProfileData = {
    id: "me",
    name: profile.owner.displayName,
    avatar: profile.owner.avatar?.src ?? "/avatars/default-square.png",
    role: typeof headline === "string" ? headline : "",
    tags,
    offers,
  };
  return { data, path: `/p/${encodeURIComponent(profile.owner.handle)}` };
}

/* 现场其他人（演示数据） */
const DETAILS: (Required<Omit<Profile, "works">> & { id: string })[] = [
  {
    id: "xiaoman",
    opening: "喜欢把复杂问题做成简单好用的界面。",
    offers: ["两天内把想法做成能点的界面", "帮你看页面哪里别扭", "一套 React 项目起步模板"],
    seeking: "对 AI 应用感兴趣的搭档",
    story: {
      title: "一款能听懂碎碎念的旅行助手",
      text: "把随口说的“想去个安静的地方”变成能照着走的行程。现在在做第一版界面。",
    },
    life: "周末喜欢坐很久的公交，看看没去过的街区。",
  },
  {
    id: "chenxu",
    opening: "模型负责想象，我负责让它稳定运行。",
    offers: ["帮你把大模型接进产品", "排查 Agent 为什么跑到一半停了", "一套现成的调用和重试代码"],
    seeking: "能一起把界面做出来的前端或产品设计",
    story: {
      title: "让会议结束后，行动真正开始",
      text: "从会议记录里找出谁答应了什么，到时间提醒本人。原型能跑通一场会。",
    },
    life: "养了两只猫，播客听得比音乐多。",
  },
  {
    id: "zhixia",
    opening: "在意每一次点击，也在意屏幕另一边的人。",
    offers: ["帮你约 5 个人做用户访谈", "一小时把使用流程画清楚", "一套可以直接用的 Figma 组件"],
    seeking: "愿意一起打磨体验的开发者",
    story: {
      title: "给独居生活多一点安心",
      text: "访谈了独居的朋友，发现大家最怕的是出事没人知道。在做一个轻量的报平安工具。",
    },
    life: "周末逛菜市场，回家照着心情做饭。",
  },
  {
    id: "zhouye",
    opening: "从接口到最后一像素都能接。",
    offers: ["从后端到页面一个人接下来", "帮你当晚把项目部署上线", "开源项目的新手任务清单"],
    seeking: "有意思的想法和行动派",
    story: {
      title: "开源项目的新手任务导航",
      text: "帮第一次参与开源的人找到做得动的任务。已经整理了几十个仓库。",
    },
    life: "骑车，越远越好。",
  },
  {
    id: "tangke",
    opening: "让代码有一点好玩，也有一点温度。",
    offers: ["给演示加上让人停下来的动效", "帮你做路演开场的交互", "一批自己录的城市声音素材"],
    seeking: "视觉设计和声音创作伙伴",
    story: {
      title: "把城市里的声音变成一座花园",
      text: "录下地铁、菜场和雨声，让每种声音长成一株植物。网页版可以走进去听。",
    },
    life: "出门常带录音笔。",
  },
  {
    id: "yizhou",
    opening: "对清楚的数据结构和可靠的系统有执念。",
    offers: ["帮你把数据表设计清楚", "看看接口扛不扛得住现场演示", "活动期间借你一台测试服务器"],
    seeking: "一起开工的产品或前端",
    story: {
      title: "把社区闲置工具共享起来",
      text: "电钻一年用不了两次，邻居之间借一下就够了。后端写好了，缺一个好用的界面。",
    },
    life: "喜欢修东西，修好了就送人。",
  },
];

export const everyone: ProfileData[] = people.map((p, i) => ({
  ...DETAILS[i],
  name: p.name,
  role: p.role,
  avatar: `/avatars/avatar-${p.image}.jpg`,
  tags: p.tag.split(" / "),
}));

const KEY = "jiaoji-profile";

export function savePublished(data: ProfileData) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // 无痕模式写不进去也不影响当前页面
  }
}

export function loadPublished(): ProfileData | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ProfileData) : null;
  } catch {
    return null;
  }
}
