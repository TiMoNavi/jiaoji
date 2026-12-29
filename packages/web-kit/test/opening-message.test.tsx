import { copyChannel } from "../src/opening-message.copy";
import { DraftSources, TopicPicker } from "../src/opening-message.picker";
import { availableTopics } from "../src/opening-message.topics";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import {
  OpeningMessage,
  openingTopics,
  Agreement,
  draftRequests,
  FriendChannels,
} from "../src/opening-message";

const source = {
  eventId: "b2374f83-36d9-45ab-a3bf-fef786351253",
  targetId: "440623f5-16de-45f6-bdef-6691ee86932c",
  recommendationId: "5f29c230-3375-42d4-a843-7b97699e1095",
};
const draft = {
  message: "我在整理公园路标，想和你聊聊怎么画路线图。",
  mine: "整理公园路标",
  theirs: "画路线图",
};
afterEach(() => vi.unstubAllGlobals());

const intro = { id: "t_open", mine: draft.mine, theirs: draft.theirs, label: "只是想认识一下" };
const direction = { ...intro, need_by: "theirs", label: "TA 想找人画路线图" };
const options = { revision: "current", automatic: null, items: [intro] };
const selected = { item: intro, revision: options.revision };
it.each([
  {
    ...options,
    items: [intro, ...["t_one", "t_two", "t_three"].map((id) => ({ ...direction, id }))],
  },
  { ...options, items: [intro, direction] },
  { ...options, items: [intro, { ...direction, id: "t_other" }], automatic: "t_other" },
  { ...options, items: [{ id: "t_intro", label: "认识一下" }] },
  { ...options, items: [{ ...intro, theirs: "发到 test@example.invalid" }] },
])("过多、编号重复、错选、不完整和含联系信息的话题一律不用 %#", async (result) => {
  const requests = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(result));
  vi.stubGlobal("fetch", requests);
  await expect(availableTopics(source, new AbortController().signal)).rejects.toBeDefined();
  expect(requests).toHaveBeenCalledOnce();
});
function profile(work: string[]) {
  return {
    brief: {
      id: "b2374f83-36d9-45ab-a3bf-fef786351253",
      name: "乔木",
      reason: "只有你自己写的需要",
      tags: [],
      tagline: "一句话上的其他信息",
    },
    facts: [],
    card: { work, identity: [], offers: [], needs: ["本场想找同伴"], tagline: "" },
  };
}
it("开场只用获准的经历，去重后推荐三件", () => {
  expect(
    openingTopics(profile(["公园路线图", " 公园路线图 ", "修图", "做步行导航", "蓝晒"])),
  ).toEqual(["公园路线图", "修图", "做步行导航"]);
});
it("需要、社交账号、隐去的联系信息、推荐理由和外部链接不拼成开场", () => {
  const facts = [
    "［邮箱已隐藏］",
    "邮箱 test@example.invalid",
    "https://example.invalid",
    "QQ号 781299",
  ];
  expect(openingTopics(profile(facts))).toEqual([]);
  expect(openingTopics(profile([]))).toEqual([]);
  const { brief, facts: visible } = profile(["公园路线图"]);
  expect(openingTopics({ brief, facts: visible })).toEqual([]);
});
it("长事实按完整字符截短，保留省略号并按屏幕可见文字去重", () => {
  const prefix = "🪐".repeat(63);
  expect(openingTopics(profile([prefix + "合作制图", prefix + "独立创作"]))).toEqual([
    prefix + "…",
  ]);
});
it("打开只给可编辑的草稿，不代发，不在界面露出不可用的话题", () => {
  const onSend = vi.fn();
  const html = renderToStaticMarkup(
    <OpeningMessage name="乔木" source={source} busy={false} onSend={onSend} onCancel={vi.fn()} />,
  );
  expect(html).toContain("想认识乔木");
  expect(html).toContain("正在核对可以聊的话题");
  expect(html).not.toContain("换一种说法");
  expect(html).toContain("发送申请");
  expect(html).not.toContain("确认发送");
  expect(html).not.toContain("test@example.invalid");
  expect(onSend).not.toHaveBeenCalled();
});

it("三项话题只选中一个，按所选方向展开本人、对方及这场想找的原话", () => {
  const need = "我想找人画路线图";
  const topics = {
    revision: "fresh",
    automatic: "t_route",
    items: [
      { id: "t_route", need_by: "mine" as const, label: need, mine: need, theirs: draft.theirs },
      {
        id: "t_mark",
        need_by: "theirs" as const,
        label: "TA 想找人整理路标",
        mine: draft.mine,
        theirs: need,
      },
      { id: "t_open", label: "只是想认识一下", mine: draft.mine, theirs: draft.theirs },
    ],
  };
  const status = { ...draft, need };
  const html = renderToStaticMarkup(
    <>
      <TopicPicker
        form={{ topics, selected: topics.items[0], status, pick: vi.fn() }}
        busy={false}
      />
      <DraftSources status={status} selected={topics.items[0]} />
    </>,
  );
  expect(html.match(/aria-pressed="true"/gu)).toHaveLength(1);
  expect(html.match(/aria-pressed="false"/gu)).toHaveLength(2);
  expect(html).toContain("你想和 TA 聊什么？");
  expect(html).toContain("<details");
  expect(html).toContain("你这场想找「" + need + "」");
  expect(html).toContain("你写的「" + draft.mine + "」");
  expect(html).toContain("TA 写的「" + draft.theirs + "」");
  const reverse = renderToStaticMarkup(<DraftSources status={status} selected={topics.items[1]} />);
  expect(reverse).toContain("TA 这场想找「" + need + "」");
  expect(renderToStaticMarkup(<DraftSources status="edited" selected={topics.items[0]} />)).toBe(
    "",
  );
});
it("没有公开话题时不编造经历，空白禁发，重试前能看到原因", () => {
  const html = renderToStaticMarkup(
    <OpeningMessage
      name="乔木"

      busy={false}
      error="已经撤回"
      onSend={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
  expect(html).toContain("已经撤回");
  expect(html).not.toContain("看到你写的");
  expect(html).toMatch(/disabled[^>]*>发送申请/u);
});

it.each(["我想聊路标", ""])("重新核对后恢复本人的原文，包括用户自己清空的草稿 %s", (value) => {
  const onSend = vi.fn();
  const html = renderToStaticMarkup(
    <OpeningMessage
      name="林禾"
      source={source}
      busy={false}
      draft={{ value, edit: vi.fn() }}
      onSend={onSend}
      onCancel={vi.fn()}
    />,
  );
  expect(html).toContain(">" + value + "</textarea>");
  expect(html).not.toContain("看到你写的");
  expect(onSend).not.toHaveBeenCalled();
});

it("换一种说法只提交引用，旧草稿迟到也不能改动最新一版", async () => {
  const pending = new Map<number, (value: Response) => void>();
  const fetcher = vi.fn<typeof fetch>(
    (_path, init) =>
      new Promise((resolve) => {
        pending.set(JSON.parse(String(init?.body)).variant, resolve);
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  const requests = draftRequests();
  const finish = vi.fn();
  const first = requests.start(source, 0, finish, selected);
  await Promise.resolve();
  const next = requests.start(source, 1, finish, selected);
  await Promise.resolve();
  pending.get(1)!(Response.json(draft));
  await next;
  pending.get(0)!(Response.json({ ...draft, message: "旧稿" }));
  await first;
  expect(finish).toHaveBeenCalledOnce();
  expect(finish).toHaveBeenCalledWith(draft);
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual(
    Array(2).fill("/api/conversations/drafts/application"),
  );
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({
    target_id: source.targetId,
    event_id: source.eventId,
    recommendation_id: source.recommendationId,
    topic: selected.item.id,
    revision: selected.revision,
    variant: 1,
  });
});
it("手写和关闭都会取消正在起草的文字，缺推荐凭据不发起草请求", async () => {
  const requests = draftRequests();
  const finish = vi.fn();
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(draft));
  vi.stubGlobal("fetch", request);
  const active = requests.start(source, 0, finish, selected);
  await Promise.resolve();
  requests.cancel();
  await active;
  await requests.start({ ...source, recommendationId: undefined }, 1, finish, selected);
  expect(finish).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledOnce();
});
it("模型失败、捏造联系方式或超长，只回到手写", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(Error())
    .mockResolvedValueOnce(Response.json({ ...draft, mine: "test@example.invalid" }))
    .mockResolvedValueOnce(Response.json({ ...draft, message: "长".repeat(81) }));
  vi.stubGlobal("fetch", request);
  const finish = vi.fn();
  const requests = draftRequests();
  for (let i = 0; i < 3; i++) await requests.start(source, i, finish, selected);
  expect(finish.mock.calls.map(([result]) => result)).toEqual([undefined, undefined, undefined]);
});
it("同意旁只有一句说明，好友渠道直接给复制按钮，不另设展开", () => {
  const html = renderToStaticMarkup(
    <>
      <Agreement />
      <FriendChannels
        friend={{
          id: source.targetId,
          channels: [{ label: "试用邮箱", kind: "email", value: "fictional@example.invalid" }],
        }}
        verify={vi.fn()}
      />
    </>,
  );
  expect(html).toContain("同意后，双方能看到彼此愿意给好友看的联系方式。");
  expect(html).toContain("fictional@example.invalid");
  expect(html).toContain("复制");
  expect(html).not.toContain("确认");
});

it("复制先核对授权，撤回、离开画像或未获剪贴板权限均不报成功", async () => {
  vi.stubGlobal("ClipboardItem", undefined);
  const writeText = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const copy = (allowed: boolean, visible = true) =>
    copyChannel(
      "演示文字",
      async () => allowed,
      () => visible,
    );
  expect(await copy(false)).toBe("请重新打开");
  expect(await copy(true, false)).toBe("请重新打开");
  expect(writeText).not.toHaveBeenCalled();
  expect(await copy(true)).toBe("请长按复制");
  expect(await copy(true)).toBe("已复制");
  expect(writeText).toHaveBeenCalledTimes(2);
});
it("手机复制在点击时登记，不给已撤销的值创建可读内容", async () => {
  class Item {
    constructor(readonly data: Record<string, Promise<Blob>>) {}
  }
  vi.stubGlobal("ClipboardItem", Item);
  const values: string[] = [];
  const write = vi.fn(async ([item]: Item[]) => {
    const text = await item.data["text/plain"];
    values.push(await text.text());
  });
  vi.stubGlobal("navigator", { clipboard: { write } });
  const pending = copyChannel(
    "试用文字",
    async () => true,
    () => true,
  );
  expect(write).toHaveBeenCalledOnce();
  expect(values).toEqual([]);
  expect(await pending).toBe("已复制");
  expect(
    await copyChannel(
      "失效值",
      async () => false,
      () => true,
    ),
  ).toBe("请重新打开");
  expect(values).toEqual(["试用文字"]);
});
