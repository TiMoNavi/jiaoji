import { afterEach, expect, it, vi } from "vitest";
import { ApiFailure } from "@jiaoji/api-client";
import { destination } from "../src/manage/navigation";
import { useRosterNavigation } from "../src/manage/participants";
import { resourceReader } from "../src/manage/resources";

const state = vi.hoisted(() => ({ ref: undefined as { current: unknown } | undefined }));
// 每次模拟重绘都执行 effect，检验相同页面不会因为请求回包再次发起补读。
vi.mock("react", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  useRef(initial: unknown) {
    return (state.ref ??= { current: initial });
  },
  useEffect(effect: () => void) {
    effect();
  },
}));

afterEach(() => {
  state.ref = undefined;
});

it("初次进入、切换同栏弹窗、读完重绘不重拉，进名单、回报名的人或首页各补读一次", () => {
  const refresh = vi.fn();
  const visit = (anchor: string) =>
    useRosterNavigation(destination("#event-" + anchor), "published", refresh);
  for (const anchor of ["overview", "invite", "overview", "edit", "timeline"]) visit(anchor);
  expect(refresh).not.toHaveBeenCalled();
  for (const [index, anchor] of ["members", "roster", "members", "overview", "roster"].entries()) {
    visit(anchor);
    visit(anchor);
    expect(refresh).toHaveBeenCalledTimes(index + 1);
  }
});

it("旧链接首次打开名单不重拉，取消后切换不增加名单读取", () => {
  const refresh = vi.fn();
  useRosterNavigation(destination("#event-roster"), "published", refresh);
  for (const anchor of ["overview", "members", "roster"])
    useRosterNavigation(destination("#event-" + anchor), "cancelled", refresh);
  expect(refresh).not.toHaveBeenCalled();
});

it("只在可恢复的错误后保留上次结果，名单到期后带回错误码并清空原数据", async () => {
  type Snapshot = { data?: string; errorCode?: ApiFailure["code"] };
  let current: Snapshot = {};
  let failure = new ApiFailure("network", "断网");
  const reader = resourceReader<string>(
    () => Promise.reject(failure),
    (next) => {
      current = typeof next === "function" ? next(current) : next;
    },
  );
  reader.replace("上一版");
  await reader.refresh();
  expect(current).toMatchObject({ data: "上一版", errorCode: "network" });
  failure = new ApiFailure("gone", "资料已到期");
  const retry = reader.refresh();
  expect(current.errorCode).toBe("network");
  await retry;
  expect(current).toMatchObject({ errorCode: "gone" });
  expect(current.data).toBeUndefined();
});
