import { afterEach, expect, it, vi } from "vitest";
import { parsePosterTarget, posterPath } from "@jiaoji/web-kit/poster";
import {
  startFromInvite,
  refreshInvitation,
  finishAdmission,
  rememberRosterLink,
} from "../src/invite-route";
import { posterReturn, rememberPoster } from "../src/poster-route";

const origin = "https://paper.invalid";
const code = "MAP234";
const entry = "/e/" + code;
const target = {
  kind: "team" as const,
  activity: "0149422a-29dc-408e-8a04-8040bf0e3a25",
  target: "1e819339-c02a-47ab-810f-ba2253430a49",
};
const path = posterPath(code, target);
const url = (path: string) => new URL(path, origin);

function browser(initial: string) {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: (key: string, value: string) => storage.set(key, value),
    getItem: (key: string) => storage.get(key) ?? null,
    removeItem: (key: string) => storage.delete(key),
  });
  const location = { href: url(initial).href, assign: vi.fn(), replace: vi.fn() };
  const history = { replaceState: vi.fn() };
  vi.stubGlobal("window", { location, history });
  return { location, history, storage };
}
afterEach(() => vi.unstubAllGlobals());

it("进入活动后会话失效，再点重新登录仍然回到原二维码指定的对象", () => {
  const { location, history, storage } = browser(path);
  finishAdmission(code);
  expect(storage.size).toBe(0);
  expect(rememberPoster(code)).toBe(true);
  location.href = url(entry).href;
  finishAdmission(code);
  expect(history.replaceState).toHaveBeenLastCalledWith(undefined, "", path);
  expect(storage.size).toBe(0);
});

it("名单组件先挂载再点登录，海报混入名单时不保留令牌，删除参数后不能恢复成有效定位", () => {
  const { location, history, storage } = browser(path.replace("#", "&roster=sample#"));
  storage.set("jiaoji-roster-link:" + code, "previous");
  history.replaceState.mockImplementation((_state, _title, next) => {
    location.href = String(next);
  });
  expect(rememberRosterLink(code)).toBe("");
  expect(rememberRosterLink(code)).toBe("");
  expect(location.href).toBe(origin + entry + "?poster=1#team");
  expect(storage.size).toBe(0);
  startFromInvite(code);
  expect(location.assign).toHaveBeenCalledWith("/start?code=" + code);
  expect([...storage.values()]).toEqual([entry + "?poster=1#team"]);
  expect(posterReturn(code, url(entry + "?join=1"))).toBe(entry + "?poster=1#team");
});

it("匿名扫码先走介绍和原有登录，报名和审批通过后在同标签准确回到同一实例和对象", () => {
  const { location, storage, history } = browser(path.replace("#", "&campaign=other#"));
  startFromInvite(code);
  expect(location.assign).toHaveBeenCalledWith("/start?code=" + code);
  expect([...storage.values()]).toEqual([path]);
  location.href = url(entry + "?join=1").href;
  expect(posterReturn("MAP235", url("/e/MAP235"))).toBeUndefined();
  refreshInvitation(code);
  expect(location.replace).toHaveBeenCalledWith(path);
  location.href = url(entry).href;
  refreshInvitation(code);
  expect(location.replace).toHaveBeenLastCalledWith(path);
  finishAdmission(code);
  expect(history.replaceState).toHaveBeenCalledWith(undefined, "", path);
  expect(storage.size).toBe(0);
  expect(posterReturn(code, url(entry))).toBeUndefined();
});

it("直接报名保留作品定位，显式通知优先，过期记录和其他来源不可跳转", () => {
  const project = posterPath(code, { ...target, kind: "board" });
  const { location, storage } = browser(project);
  refreshInvitation(code);
  expect(location.replace).toHaveBeenCalledWith(project);
  startFromInvite(code);
  expect(posterReturn(code, url(entry + "?notice=old#team"))).toBeUndefined();
  expect(posterReturn(code, url(path))).toBe(path);
  for (const invalid of [
    "https://foreign.invalid" + project,
    "/other",
    project.replace(code, "MAP235"),
    "//foreign.invalid" + path,
  ]) {
    storage.set([...storage.keys()][0]!, invalid);
    expect(posterReturn(code, url(entry))).toBeUndefined();
  }
});

it("拒绝重复、缺失、格式错误、混有通知或名单的定位信息，不交给同类默认入口", () => {
  expect(parsePosterTarget(url(path))).toEqual(target);
  expect(parsePosterTarget(url(entry))).toBeUndefined();
  for (const key of [
    "activity",
    "target",
    "poster",
    "notice",
    "notice_event",
    "notice_version",
    "roster",
  ]) {
    const mixed = url(path);
    mixed.searchParams.append(key, "1");
    expect(parsePosterTarget(mixed)).toBeNull();
    expect(posterReturn(code, mixed)).toBe(entry + "?poster=1#team");
  }
  for (const malformed of [
    path.replace(target.target, ""),
    path.replace(target.activity, "bad"),
    path.replace("#team", "#foo"),
    path.replace("poster=1", "poster=2"),
  ])
    expect(parsePosterTarget(url(malformed))).toBeNull();
});

it("登录后可直接入场，回跳只使用本标签暂存的本站定位，不改变普通名单入口", () => {
  const { location, history } = browser(path);
  startFromInvite(code);
  location.href = url(entry + "?join=1").href;
  finishAdmission(code);
  expect(history.replaceState).toHaveBeenCalledWith(undefined, "", path);
  location.href = url(entry + "?roster=sample").href;
  startFromInvite(code);
  expect(location.assign).toHaveBeenLastCalledWith("/start?code=" + code + "&roster=sample");
});

it("不允许临时存储的浏览器仍可打开海报，不保留混入的名单参数", () => {
  const { location, history } = browser(path.replace("?", "?roster=guest&"));
  const blocked = () => {
    throw new Error("临时存储不可用");
  };
  vi.stubGlobal("sessionStorage", { getItem: blocked, setItem: blocked, removeItem: blocked });
  expect(rememberRosterLink(code)).toBe("");
  expect(history.replaceState).toHaveBeenCalled();
  location.href = url(path).href;
  expect(rememberRosterLink(code)).toBe("");
  expect(posterReturn(code, url(path))).toBe(path);
});
