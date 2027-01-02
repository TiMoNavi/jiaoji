import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Fact, type PersonBrief } from "@jiaoji/schema";
import {
  PeopleDirectiveView,
  type PeopleDirective,
} from "@jiaoji/feature-discovery/directive-view";

const eventId = randomUUID();
const person: PersonBrief = {
  id: randomUUID(),
  recommendation_id: randomUUID(),
  name: "溪桥",
  handle: "isle",
  tagline: "绘制无障碍路线",
  tags: [],
  reason: "能帮你核对路面坡度。本人做过无障碍地图。",
};
function render(directive: PeopleDirective, allowIntroduce = true, hasReply = false) {
  const load = vi.fn();
  const page = renderToStaticMarkup(
    <PeopleDirectiveView
      eventId={eventId}
      allowIntroduce={allowIntroduce}
      hasReply={hasReply}
      directive={directive}
      say={vi.fn()}
      load={load}
    />,
  );
  expect(load).not.toHaveBeenCalled();
  return page;
}

it("仅回顾时忽略历史介绍草稿，不提供新的介绍操作", () => {
  const detail = render(
    {
      directive_id: "paper",
      tool: "ui.open_person",
      args: { person, intro_draft: { draft_id: randomUUID(), note: "不应重现的介绍稿" } },
    },
    false,
  );
  expect(detail).not.toContain("发送介绍请求");
  expect(detail).not.toContain("不应重现的介绍稿");
});

const help = "对方写道「做过触觉地图」，你可以就这件事向对方请教。";
const mutual = help + "你提到「测试读屏软件」，这也能帮到对方。";
const interest = "你提到「看展」，对方提到「看展」，可以从共同兴趣聊起。";

function cards(people: PersonBrief[], allowIntroduce = true) {
  return render(
    {
      directive_id: "batch",
      tool: "ui.show_people",
      args: { people },
    },
    allowIntroduce,
  );
}

function expectSlipPortrait(html: string, photo?: string) {
  const sources = Array.from(html.matchAll(/<img\b[^>]*\ssrc="([^"]*)"/gu), (match) => match[1]);
  expect(sources).toEqual([photo ?? "/avatars/default-rect.png"]);
  if (photo) expect(html).not.toContain("/avatars/default-");
  else expect(html).toContain('data-shape="rect"');
}

it.each([
  [help, "能帮你什么"],
  [mutual, "你们互补在哪"],
  [interest, "共同兴趣"],
  ["可以聊聊上一次的作品。", "推荐理由"],
])("原样展示核验过的理由 %s，只给有双向依据的推荐标注互补", (reason, heading) => {
  const html = cards([
    {
      ...person,
      reason,
      angle: "双方都需要",
      note: "没有授权的补充",
      opener: "另一条未确认的提示",
    },
  ]);
  expect(html).toContain(heading);
  expect(html).toContain(reason);
  if (reason !== mutual) expect(html).not.toContain("你们互补在哪");
  expect(html).not.toMatch(/双方都需要|没有授权的补充|另一条未确认的提示/);
});

it("整张简卡只打开完整画像，理由在对话里，介绍在详情内", () => {
  const html = cards([person]);
  const action = html.split('aria-label="看第 1 位 溪桥的详情"')[1]?.split("</button>")[0] ?? "";
  expectSlipPortrait(action);
  expect(action).toContain(person.tagline);
  expect(action).not.toContain(person.reason);
  expect(action).not.toContain("查看完整主页");
  expect(html.split("</article>")[1]).toContain(person.reason);
  expect(action).not.toContain("想认识 TA");
  expect(html).not.toContain("想认识 TA");
  expect(cards([person], false)).not.toContain("想认识 TA");
  const old = { ...person, recommendation_id: undefined };
  expect(cards([old])).not.toContain("想认识 TA");
});

it("没有匹配时不编人，仍给出下一步", () => {
  const html = cards([]);
  expect(html).toContain("暂时没有合适的人");
  expect(html).toContain("换个");
  expect(html).not.toContain("<article");
});

it("仅回顾时不展示候选夹中以前的私人草稿，头像不用字母", () => {
  const html = render(
    {
      directive_id: "star",
      tool: "ui.show_shortlist",
      args: {
        people: [person],
        drafts: [{ person_id: person.id, draft_id: randomUUID(), note: "未发送的留言" }],
      },
    },
    false,
  );
  expect(html).not.toContain("未发送的留言");
  expectSlipPortrait(html);
  expect(html).toContain("看第 1 位 溪桥的详情");
  expect(html).not.toContain("检查介绍草稿");
});

it("对比表的人名和头像也能打开对应主页", () => {
  const other = { ...person, id: randomUUID(), name: "树港" };
  const html = render({
    directive_id: "table",
    tool: "ui.compare_people",
    args: { people: [person, other], rows: [] },
  });
  expect(html).toContain("查看溪桥的完整主页");
  expect(html).toContain("查看树港的完整主页");
});
it("只使用已授权的头像地址，媒体编号或本人素材库不能替代", () => {
  const mediaId = randomUUID();
  const profile = (src?: string): PersonBrief["page"] => ({
    schemaVersion: 2,
    scope: "global",
    owner: { displayName: person.name, handle: "isle", avatar: { mediaId, src, alt: "" } },
    layout: {
      template: "manual",
      theme: { name: "default", cover: "grid", accent: "#5b3df5" },
      blocks: [],
    },
    facts: [],
    meta: { view: "event", publishedNo: 1 },
  });
  const url = `/api/profiles/isle/media/${mediaId}?event_id=${eventId}`;
  expectSlipPortrait(cards([{ ...person, page: profile(url) }]), url);
  for (const src of [undefined, "/api/me/profile/media/" + mediaId]) {
    const html = cards([{ ...person, page: profile(src) }]);
    expectSlipPortrait(html);
    expect(html).not.toMatch(/\/api\/(avatars|me)\//u);
  }
});
it("回放详情只给手动入口，未拿到新授权前不复述旧名字、理由和草稿", () => {
  const html = render({
    directive_id: "open",
    tool: "ui.open_person",
    args: { person, intro_draft: { draft_id: randomUUID(), note: "旧留言" } },
  });
  expect(html).toContain("查看这位成员的主页");
  expect(html).not.toContain("查看介绍草稿");
  expect(html).not.toContain("<dialog");
  expect(html).not.toContain(person.name);
  expect(html).not.toContain(person.reason);
  expect(html).not.toContain("旧留言");
});

it("本次申请只给独立窗口入口，需要真实推荐记录", () => {
  const open = (item: PersonBrief) =>
    render({
      directive_id: "open",
      tool: "ui.open_person",
      args: { person: item, application: true },
    });
  expect(open({ ...person, recommendation_id: randomUUID() })).toContain("打开申请窗");
  expect(open({ ...person, recommendation_id: undefined })).not.toContain("打开申请窗");
  const old = render({
    directive_id: "old",
    tool: "ui.open_person",
    args: {
      person,
      application: true,
      intro_draft: { draft_id: randomUUID(), note: "旧申请原话" },
    },
  });
  expect(old).toContain("查看这位成员的主页");
  expect(old).not.toMatch(/打开申请窗|旧申请原话|发送申请/u);
});

function pageWithHistory(): NonNullable<PersonBrief["page"]> {
  return {
    schemaVersion: 2,
    scope: "global",
    owner: { displayName: person.name, handle: "isle" },
    layout: {
      template: "manual",
      theme: { name: "default", cover: "grid", accent: "#5b3df5" },
      blocks: [
        {
          id: "b_3hTq8x",
          type: "about",
          factIds: ["f_7Kx2mP9q"],
          props: {},
          hidden: false,
          userLocked: false,
        },
      ],
    },
    facts: [
      Fact.parse({
        id: "f_7Kx2mP9q",
        role: "evidence",
        block: "about",
        status: "confirmed",
        text: "仅详情可见的经历",
        source: { kind: "user_edit" },
        data: { kind: "bio", text: "仅详情可见的经历" },
      }),
    ],
    meta: { view: "event", publishedNo: 1 },
  };
}

it("简卡只展示已核验的标签，没有一句话也不拿经历、身份或需要补位", () => {
  const page = pageWithHistory();
  const html = cards([
    {
      ...person,
      tagline: "",
      page,
      tags: ["步行", "小红书：未获准的账号", "桥梁", "地图", "超出的标签"],
      evidence: "未获准的证据",
      note: "私下想找的人",
    },
  ]);
  expect(html).not.toMatch(/仅详情可见|未获准|私下想找|超出的标签/);
  for (const tag of ["步行", "桥梁", "地图"]) expect(html).toContain(tag);
  expect(html).toContain(person.name);
  expect(html).toContain(person.reason);
});
it("简卡不会错用别人的头像、别场头像或未经核对的联系方式", () => {
  const mediaId = randomUUID();
  const src = (owner: string, event: string, media: string) =>
    `/api/profiles/${owner}/media/${media}?event_id=${event}`;
  for (const url of [
    src("peer", eventId, mediaId),
    src("isle", randomUUID(), mediaId),
    src("isle", eventId, randomUUID()),
  ]) {
    const page: PersonBrief["page"] = {
      schemaVersion: 2,
      scope: "global",
      owner: { displayName: person.name, handle: "isle", avatar: { mediaId, src: url, alt: "" } },
      layout: {
        template: "manual",
        theme: { name: "default", cover: "grid", accent: "#5b3df5" },
        blocks: [],
      },
      facts: [],
      meta: { view: "event", publishedNo: 1 },
    };
    const html = cards([
      { ...person, page, tagline: "发邮件给 me@example.invalid", reason: "添加微信 friend_123" },
    ]);
    expect(html).not.toMatch(/example.invalid|friend_123|\/api\/profiles/);
    expectSlipPortrait(html);
  }
});
it("简卡不会把社交账号、隐藏字符或链接拼到可见字段和按钮名称", () => {
  const html = cards([
    {
      ...person,
      name: "帐号 @private",
      tagline: "小红书：bridge-demo",
      reason: "github.com/bridge-demo",
    },
  ]);
  expect(html).not.toMatch(/private|bridge-demo|github\.com/);
  expect(html).toContain("本场成员");
});

it("同一回合已有助手正文时，简卡后不重复解释理由", () => {
  const html = render(
    {
      directive_id: "batch",
      tool: "ui.show_people",
      args: { people: [person] },
    },
    true,
    true,
  );
  expect(html).toContain(person.tagline);
  expect(html).not.toContain(person.reason);
  expect(html).not.toContain("pp-reason");
});

it("候选夹只显示标记为感兴趣的人，不带入申请草稿", () => {
  const html = render({
    directive_id: "star",
    tool: "ui.show_shortlist",
    args: {
      people: [person],
      drafts: [{ person_id: person.id, draft_id: randomUUID(), note: "未发送的留言" }],
    },
  });
  expect(html).toContain("看第 1 位 溪桥的详情");
  expect(html).toContain("你标记为感兴趣的人（1）");
  expect(html).not.toMatch(/想认识 TA|检查介绍草稿|未发送的留言/);
});

it("空候选夹提示可以标记感兴趣的人，不暗示申请状态", () => {
  const html = render({
    directive_id: "empty",
    tool: "ui.show_shortlist",
    args: { people: [], drafts: [] },
  });
  expect(html).toContain("在对话里标记感兴趣的人");
  expect(html).not.toMatch(/想认识|申请|已发送/);
});

it("即使账号头像路径本身有效，也须核对推荐对象、本场授权和发布版本", () => {
  const page = pageWithHistory();
  const url = "/api/avatars/isle?v=1";
  page.owner.avatar = { src: url, alt: "" };
  expectSlipPortrait(cards([{ ...person, page }]), url);
  expectSlipPortrait(cards([{ ...person, page: { ...page, scope: "event:" + eventId } }]), url);
  const invalid: PersonBrief[] = [
    { ...person, page, handle: undefined },
    { ...person, page, handle: "another" },
    { ...person, page: { ...page, scope: "event:" + randomUUID() } },
    { ...person, page: { ...page, meta: { ...page.meta, draftVersion: 1 } } },
    { ...person, page: { ...page, meta: { view: "event" } } },
    { ...person, page: { ...page, meta: { view: "owner", publishedNo: 1 } } },
  ];
  for (const candidate of invalid) {
    const html = cards([candidate]);
    expect(html).not.toContain(url);
    expectSlipPortrait(html);
  }
});

it("没有本次推荐凭据的旧记录只保留详情入口，不重放标签和推荐理由", () => {
  const html = cards([{ ...person, recommendation_id: undefined, tags: ["旧记录里的标签"] }]);
  expect(html).not.toContain("旧记录里的标签");
  expect(html).not.toContain(person.reason);
  expect(html).toContain("看第 1 位 溪桥的详情");
});
