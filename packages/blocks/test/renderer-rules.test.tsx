import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ProfileData } from "@jiaoji/schema";
import {
  defaultMediaUrl,
  ProfilePage,
  labDraftToProfile,
  sampleProfile,
  toAmberData,
  type SampleFactSeed,
} from "../src";

function renderData(profile: ProfileData) {
  return toAmberData(profile, {
    owner: profile.owner,
    ownerView: profile.meta.view === "owner" || profile.meta.view === undefined,
    mediaUrl: defaultMediaUrl,
    channels: [],
  });
}

function profileWith(type: string, seeds: Omit<SampleFactSeed, "block">[]) {
  const facts = seeds.map((seed) => ({ ...seed, block: type }));
  return ProfileData.parse(sampleProfile("虚构栏目", type, undefined, facts));
}

it("访客看不到草稿经历，其标题也不出现在“能给”的依据里", () => {
  const profile = profileWith("experience", [
    { role: "evidence", text: "搭建布景", data: { title: "拟建展厅" } },
  ]);
  const evidence = profile.facts[1]!;
  evidence.status = "draft";
  profile.facts.push({
    ...evidence,
    id: "f_TeamX234",
    role: "offer",
    block: "offers",
    status: "confirmed",
    text: "能帮你排版",
    data: { title: "能帮你排版", backedBy: [evidence.id] },
  });
  profile.layout.blocks.push({
    id: "b_Extra2",
    type: "offers",
    factIds: [profile.facts[2]!.id],
    props: {},
    hidden: false,
    userLocked: false,
  });

  const owner = renderData(ProfileData.parse(profile));
  expect(owner.drafts).toEqual({ experience: 1 });
  expect(owner.lists?.[0]?.items[0]?.note).toBe("依据：拟建展厅");

  profile.meta.view = "anyone";
  const page = renderToStaticMarkup(<ProfilePage profile={profile} />);
  expect(page).toContain("能帮你排版");
  expect(page).not.toContain("拟建展厅");
});

it("话题变少后用列表展示，草稿计数只出现在本人看到的词块上", () => {
  const profile = profileWith(
    "ask_me",
    ["布景", "道具", "场记"].map((topic) => ({
      role: "interest",
      text: topic,
      data: { topic, question: `怎么做${topic}？` },
    })),
  );
  profile.facts[1]!.status = "draft";
  const owner = renderData(profile);
  expect(owner.clouds?.[0]).toMatchObject({ id: "ask-me", draft: 1 });
  expect(owner.drafts).toBeUndefined();

  profile.meta.view = "anyone";
  const visitor = renderData(profile);
  expect(visitor.clouds).toBeUndefined();
  expect(visitor.lists?.[0]?.items.map((item) => item.title)).toEqual([
    "怎么做道具？",
    "怎么做场记？",
  ]);
  expect(visitor.drafts).toBeUndefined();
});

it("经历只有原文时提取时间和描述，已显示的职位不重复", () => {
  const profile = profileWith("experience", [
    { role: "evidence", text: "2022-2024，剧场助理，负责灯光排布。", data: { title: "剧场助理" } },
  ]);
  expect(renderData(profile).experience?.entries[0]).toMatchObject({
    title: "剧场助理",
    period: "2022–2024",
    details: ["负责灯光排布。"],
  });
});

it("个人主页按版式保留教育经历，时间线不会重复已经显示过的内容", () => {
  const profile = profileWith("education", [
    {
      role: "evidence",
      text: "学习空间设计",
      data: {
        school: "山城学院",
        major: "空间设计",
        degree: "本科",
        period: "2016–2020",
        details: ["山城学院｜本科｜空间设计", "参加社区剧场设计活动"],
      },
    },
  ]);
  expect(renderData(profile).education?.entries[0]).toMatchObject({
    title: "山城学院",
    role: "空间设计 · 本科",
    details: ["参加社区剧场设计活动"],
  });
});

it("只有一个快捷入口时省略导航，同时保留目录和对应的章节", () => {
  const profile = profileWith("about", [
    { role: "identity", text: "机械爱好者", data: { kind: "bio", text: "机械爱好者" } },
  ]);
  expect(renderData(profile).opening?.shortcuts).toBeUndefined();
  const page = renderToStaticMarkup(<ProfilePage profile={profile} />);
  expect(page).toContain('href="#bio-intro"');
  expect(page).toContain('id="bio-intro"');
});

it("多份封面草稿里，第一条校验通过的封面保留，另外两条写入跳过清单", () => {
  const facts = ["", "小剧场布景师", "另一份介绍"].map((headline, index) => ({
    block: "cover",
    id: `f_TestXY2${index + 2}`,
    value: { headline },
    text: headline,
    confirmed: true,
  }));
  const { profile, counts, skipped } = labDraftToProfile({ facts });
  expect(profile.facts.map(({ text }) => text)).toEqual(["小剧场布景师"]);
  expect(counts.cover).toEqual({ received: 3, used: 1 });
  expect(skipped.map(({ id }) => id)).toEqual([facts[0]!.id, facts[2]!.id]);
});
