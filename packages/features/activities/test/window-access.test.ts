import { expect, vi, it, afterEach } from "vitest";
import { api } from "@jiaoji/api-client";
import { windowDigest, blockDefinition } from "@jiaoji/schema";
import { openWindow, type WindowProps } from "../src/external/access";

vi.mock("@jiaoji/api-client", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  api: vi.fn(),
}));

const eventId = "60000000-0000-4000-8000-000000000002";
const userId = "30000000-0000-4000-8000-000000000002";
const owner = { id: userId, display_name: "不应直接取值" };
const item: WindowProps["activity"] = {
  id: "10000000-0000-4000-8000-000000000002",
  kind: "echo_wall",
  title: "回声",
  config: {},
  open: true,
  version: 3,
  links: {},
  data: {
    commit_scope: "test-scope",
    window: { version: blockDefinition("echo_wall").version, digest: windowDigest("echo_wall")! },
    mine: [],
  },
};
const props: WindowProps = {
  activity: item,
  eventId,
  code: "unused",
  timeZone: "Asia/Shanghai",
  ended: false,
  participant: true,
  organizer: false,
  onsite: false,
  items: [item],
  onChange: vi.fn(),
};

function setup(last = owner, current = item) {
  vi.stubGlobal("document", {});
  let calls = 0;
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === "/account/me") return calls++ ? last : owner;
    if (path === "/me") return { id: userId, display_name: "小禾", providers: ["不传给窗口"] };
    if (path === `/events/${eventId}/home`)
      return { event_id: eventId, poster: { title: "茶话会" }, ended: false };
    if (path === `/events/${eventId}/activities`) return { items: [current] };
    throw new Error("未声明的请求");
  });
}

afterEach(() => {
  vi.mocked(api).mockReset();
  vi.unstubAllGlobals();
});

it("拒绝个人信息照常进入，不取主页、头像或账号昵称", async () => {
  setup();
  const result = await openWindow(
    props,
    { nickname: false, avatar: true },
    new AbortController().signal,
  );
  expect(result.input.self).toBeUndefined();
  expect(result.input.event).toEqual({ title: "茶话会" });
  expect(vi.mocked(api).mock.calls.map(([path]) => path)).not.toContain("/me");
});

it("勾选后才读取昵称，并以最后复核的记录构造内容", async () => {
  setup(owner, {
    ...item,
    data: { ...item.data, mine: [{ id: "private", mine: true, values: { note: "刚提交" } }] },
  });
  const result = await openWindow(
    props,
    { nickname: true, avatar: false },
    new AbortController().signal,
  );
  expect(result.input.self).toEqual({ nickname: "小禾" });
  expect(result.input.records).toEqual([{ note: "刚提交" }]);
  expect(JSON.stringify(result.input)).not.toContain(userId);
});

it("资料读取期间换号、撤权或页面离开，均须丢弃已经取到的结果", async () => {
  const choices = { nickname: true, avatar: false };
  const controller = new AbortController();
  setup({ ...owner, id: eventId });
  await expect(openWindow(props, choices, controller.signal)).rejects.toThrow();
  setup(owner, { ...item, data: { ...item.data, window: undefined } });
  await expect(openWindow(props, choices, controller.signal)).rejects.toThrow();
  setup();
  const pending = openWindow(props, choices, controller.signal);
  controller.abort();
  await expect(pending).rejects.toThrow();
});
