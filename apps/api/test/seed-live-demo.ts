import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createDb } from "@jiaoji/db";
import type { EventSummary, OwnedEvent } from "@jiaoji/schema";
import { createAccountService } from "@jiaoji/identity/account/service";
import { createEventService, localSignups } from "./support/local/events";
import { createProfileService } from "./support/local/profile";

type SeedUser = { id: string; username: string; name: string; password: string };

const users = JSON.parse(
  await readFile("/etc/jiaoji/jiaoji-demo-test-users.json", "utf8"),
) as SeedUser[];
const required = [
  "DATABASE_URL",
  "LOGTO_ISSUER",
  "IDENTITY_HASH_KEY",
  "TERMS_POLICY_VERSION",
  "PRIVACY_POLICY_VERSION",
  "MATCH_POLICY_VERSION",
] as const;
for (const key of required) if (!process.env[key]) throw new Error(`missing ${key}`);

const { db, client } = createDb();
const issuer = process.env.LOGTO_ISSUER!;
const identityKey = process.env.IDENTITY_HASH_KEY!;
const accountService = createAccountService(db, {
  terms: process.env.TERMS_POLICY_VERSION!,
  privacy: process.env.PRIVACY_POLICY_VERSION!,
  match: process.env.MATCH_POLICY_VERSION!,
});
const eventService = createEventService(db);
const signups = localSignups(db);
const title = "交集测试｜AI × 产品共创局（虚构测试活动）";

function subjectHash(sub: string) {
  return createHmac("sha256", identityKey)
    .update("logto")
    .update("\0")
    .update(`logto:${issuer}:${sub}`)
    .digest("hex");
}

const accounts = [];
for (const user of users) {
  const claims = [{ provider: "logto", subject: subjectHash(user.id) }];
  const existing = await accountService.signIn(claims);
  const account =
    existing ??
    (await accountService.onboard(claims, {
      displayName: user.name,
      birthYear: 1998,
      privacyVersion: accountService.versions.privacy,
      termsVersion: accountService.versions.terms,
    }));
  accounts.push(account);
}

const mine = await eventService.mine(accounts[0]!.id);
let activity: EventSummary | OwnedEvent | undefined = [...mine.organized, ...mine.joined].find(
  (item) => item.title === title,
);
if (!activity) {
  const start = new Date("2027-01-16T09:00:00+08:00").toISOString();
  const end = new Date("2027-01-16T18:00:00+08:00").toISOString();
  activity = await eventService.create(accounts[0]!.id, {
    kind: "hackathon",
    audience: "想体验组队协作的开发者、设计师与研究者。此活动和成员资料均为虚构测试数据。",
    join_policy: "open",
    people_visibility: "public",
    registration_paused: false,
    join_deadline: null,
    announcement:
      "这是交集功能测试活动，账号、画像与活动内容均为虚构数据。欢迎体验报名、画像、队友发现和活动广场。",
    settings: { plaza: { enabled: true, posting: "members" }, album: { enabled: true } },
    title,
    subtitle: "用一场模拟组队，体验交集完整流程",
    keywords: ["功能测试", "AI", "组队", "共创"],
    description:
      "虚构的功能体验活动。5 位模拟参与者分别覆盖产品设计、后端数据、AI 应用、硬件原型和研究体验方向，可用于体验活动报名、画像浏览、匹配推荐与活动广场。所有人物与项目均为测试资料，不代表真实经历。",
    starts_at: start,
    ends_at: end,
    location: "线上测试空间",
    organizer_name: accounts[0]!.displayName,
    capacity: 30,
    fee: "免费（模拟活动）",
    highlights: [
      { title: "虚构角色", text: "5 位模拟成员，技能方向各不相同" },
      { title: "体验流程", text: "报名、画像、匹配与广场均可测试" },
    ],
    agenda: [
      { time: "09:00", title: "进入活动并浏览成员画像" },
      { time: "13:00", title: "体验组队推荐与活动广场" },
    ],
    notes: ["本活动内容均为虚构测试数据"],
  });
}
if (!activity) throw new Error("could not create demo event");
if (activity.status !== "published")
  activity = await eventService.publish(accounts[0]!.id, activity.id);
if (!activity.code) throw new Error("published event has no invite code");

const profileService = createProfileService(db, {
  defaultEvent: async () => activity!.id,
  eventContext: async (id) => eventService.context(id),
});

const profiles = [
  {
    headline: "把复杂需求变成清晰、可验证的产品体验",
    intro: "虚构测试画像｜产品设计与用户研究方向，正在体验跨职能组队。",
    project: {
      title: "共创任务看板（测试项目）",
      note: "梳理活动报名到组队的体验流程",
      stage: "prototype",
    },
    interest: {
      title: "服务设计",
      note: "喜欢把复杂流程画成简单地图",
      description: "虚构兴趣资料，用于测试画像展示。",
      icon: "design",
    },
    stack: {
      group: "设计研究（测试）",
      items: [
        { name: "Figma", level: "working" },
        { name: "访谈归纳", level: "strong" },
      ],
    },
    seeking: {
      title: "找后端与 AI 伙伴一起验证组队体验",
      detail: "虚构需求，用于测试同场画像与推荐。",
    },
  },
  {
    headline: "让数据服务稳定、清晰，也方便团队快速迭代",
    intro: "虚构测试画像｜后端工程与数据建模方向，喜欢从接口边界开始协作。",
    project: {
      title: "活动报名 API（测试项目）",
      note: "为虚构活动设计成员状态与容量校验",
      stage: "beta",
    },
    interest: {
      title: "开源工具",
      note: "周末会做小型命令行工具",
      description: "虚构兴趣资料，用于测试内容分区。",
      icon: "code",
    },
    stack: {
      group: "后端（测试）",
      items: [
        { name: "TypeScript", level: "strong" },
        { name: "PostgreSQL", level: "working" },
      ],
    },
    seeking: {
      title: "找产品与设计伙伴一起打磨报名 API",
      detail: "虚构需求，用于测试活动成员和推荐流程。",
    },
  },
  {
    headline: "用可靠的小模型能力，让产品里的 AI 真正可用",
    intro: "虚构测试画像｜AI 应用与检索评估方向，关注可解释和可复现。",
    project: {
      title: "队友推荐评估集（测试项目）",
      note: "为虚构角色设计可解释的匹配案例",
      stage: "prototype",
    },
    interest: {
      title: "信息检索",
      note: "常比较不同排序策略的结果",
      description: "虚构兴趣资料，用于测试推荐卡片。",
      icon: "search",
    },
    stack: {
      group: "AI 应用（测试）",
      items: [
        { name: "Python", level: "strong" },
        { name: "向量检索", level: "learning" },
      ],
    },
    seeking: {
      title: "找数据与产品伙伴一起检查推荐解释",
      detail: "虚构需求，用于测试队友发现功能。",
    },
  },
  {
    headline: "把传感器、固件和交互原型连成能演示的系统",
    intro: "虚构测试画像｜嵌入式与硬件原型方向，擅长快速搭出可体验的样机。",
    project: {
      title: "桌面环境感知器（测试项目）",
      note: "组合温湿度采集与可视化面板",
      stage: "prototype",
    },
    interest: {
      title: "动手制作",
      note: "喜欢用纸板和现成模块搭原型",
      description: "虚构兴趣资料，方便体验画像浏览。",
      icon: "maker",
    },
    stack: {
      group: "原型（测试）",
      items: [
        { name: "ESP32", level: "working" },
        { name: "激光切割", level: "learning" },
      ],
    },
    seeking: {
      title: "找设计伙伴一起做可触摸的演示原型",
      detail: "虚构需求，用于测试互补技能推荐。",
    },
  },
  {
    headline: "用轻量研究找到用户真正需要解决的问题",
    intro: "虚构测试画像｜用户研究与内容策略方向，擅长整理访谈线索。",
    project: {
      title: "新手协作路径研究（测试项目）",
      note: "将模拟访谈整理成可行动的改进点",
      stage: "beta",
    },
    interest: {
      title: "城市观察",
      note: "会记录公共空间里的小细节",
      description: "虚构兴趣资料，用于测试活动主页。",
      icon: "notes",
    },
    stack: {
      group: "研究（测试）",
      items: [
        { name: "访谈", level: "strong" },
        { name: "可用性测试", level: "working" },
      ],
    },
    seeking: {
      title: "找工程伙伴一起验证研究结论",
      detail: "虚构需求，用于测试活动报名和组队推荐。",
    },
  },
];

const seeded = [];
for (let index = 0; index < accounts.length; index++) {
  const account = accounts[index]!;
  const current = await profileService.view(account.id);
  if (current.published_no) {
    seeded.push({
      id: account.id,
      handle: account.handle,
      name: account.displayName,
      profile: "existing",
    });
  } else {
    const sample = profiles[index]!;
    const records = [
      {
        block: "cover",
        text: sample.headline,
        value: { headline: sample.headline, intro: sample.intro },
      },
      { block: "projects", text: sample.project.title, value: sample.project },
      { block: "interests", text: sample.interest.title, value: sample.interest },
      { block: "stack", text: sample.stack.group, value: sample.stack },
      { block: "seeking", text: sample.seeking.title, value: sample.seeking },
    ];
    const quotes = records.map((item) => `虚构测试资料：${item.text}`);
    const result = await profileService.propose(
      account.id,
      {
        ops: records.map((item, i) => ({
          op: "add" as const,
          block: item.block,
          text: item.text,
          value: item.value,
          origin: "said" as const,
          quote: quotes[i],
          ...(item.block === "seeking" ? { scope: "event" as const } : {}),
        })),
      },
      { actor: "user", userTexts: async () => quotes },
    );
    if (result.rejected.length)
      throw new Error(`profile ${account.handle} rejected ${JSON.stringify(result.rejected)}`);
    const ids = result.applied.flatMap((item) => (item.fact_id ? [item.fact_id] : []));
    if (ids.length) await profileService.confirm(account.id, ids);
    await profileService.publish(account.id);
    seeded.push({
      id: account.id,
      handle: account.handle,
      name: account.displayName,
      profile: "published",
    });
  }
}

for (const account of accounts.slice(1))
  await signups.join({ user_id: account.id, code: activity.code! });
const members = await signups.roster({ event_id: activity.id });
console.info(
  JSON.stringify(
    {
      event: {
        id: activity.id,
        code: activity.code,
        title: "title" in activity ? activity.title : activity.info.title,
        member_count: activity.member_count,
      },
      users: seeded,
      active_members: members.members.length,
    },
    null,
    2,
  ),
);
await client.end();
