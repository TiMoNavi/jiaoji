import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { ApiFailure } from "@jiaoji/api-client";
import { IntroductionCheckFailed, type Authorized } from "../src/person-access";
import { accessFailure, reviewed, type Access } from "../src/swipe/access";

function visibleProfile(): Authorized {
  return {
    brief: { id: randomUUID(), name: "林禾", tagline: "", tags: [] },
    facts: [],
    card: { identity: [], tagline: "", work: ["纸桥地图"], offers: [], needs: ["不应引用"] },
    page: {
      schemaVersion: 2,
      scope: "global",
      owner: { displayName: "林禾", handle: "linhe" },
      layout: {
        template: "manual",
        theme: { name: "default", cover: "grid", accent: "#5b3df5" },
        blocks: [],
      },
      facts: [],
      meta: { view: "event", publishedNo: 1 },
    },
  };
}

const none = { kind: "none" as const };
const initial: Access = { phase: "checking" };
const unavailable = new ApiFailure("unavailable", "旧姓名林禾和纸桥地图");

it("首次和重新核对后都先回到可编辑状态，只保留当前本人可见的开场事实", () => {
  const record = visibleProfile();
  const state = reviewed(initial, record, none);
  expect(state).toEqual({
    phase: "ready",
    name: "林禾",
    topics: ["纸桥地图"],
    version: 1,
    relation: none,
  });
  const fresh = visibleProfile();
  fresh.brief.name = "小禾";
  fresh.card!.work = ["新路线图"];
  expect(reviewed(initial, fresh, none)).toMatchObject({
    relation: none,
    name: "小禾",
    topics: ["新路线图"],
  });
});

it("可见性复核读到同一份资料保持可编辑；换版、改名、来信和撤回需要重新判断", () => {
  const detail = visibleProfile();
  const state = reviewed(initial, detail, none);
  if (state.phase !== "ready") throw new Error("未能载入测试画像");
  const confirmed = state;
  const incoming = { kind: "incoming" as const, id: randomUUID(), message: "想聊聊路线地图" };
  const fresh = reviewed(state, detail, incoming);
  expect(fresh).toMatchObject({ relation: incoming });
  expect(reviewed(fresh, detail, none)).toEqual(state);
  expect(reviewed(confirmed, detail, none)).toBe(confirmed);
  detail.page.meta.publishedNo = 2;
  expect(reviewed(confirmed, detail, none)).toMatchObject({ version: 2, relation: none });
  detail.page.meta.publishedNo = 1;
  detail.brief.name = "小禾";
  expect(reviewed(confirmed, detail, none)).toMatchObject({ name: "小禾", relation: none });
  detail.brief.name = "林禾";
  detail.card!.work = [];
  expect(reviewed(confirmed, detail, none)).toMatchObject({ topics: [], relation: none });
});

it.each(["compose", "append", "accept"] as const)(
  "%s 核对失败只显示重新核对入口，写入后的故障不能误称未发送",
  (mode) => {
    const background = accessFailure(unavailable, mode);
    const check = accessFailure(new IntroductionCheckFailed(unavailable), mode, true);
    const uncertain = accessFailure(unavailable, mode, true);
    for (const state of [background, check, uncertain]) {
      expect(state.phase).toBe("recheck");
      expect(JSON.stringify(state)).not.toMatch(/林禾|纸桥地图|已失效/);
      expect(reviewed(state, visibleProfile(), none)).toBe(state);
    }
    if (mode === "compose")
      expect(check).toMatchObject({
        message: expect.stringContaining("本次申请没有发出，理由已保留"),
      });
    expect(uncertain).toMatchObject({ inbox: true, message: expect.stringContaining("收件箱") });
    expect(JSON.stringify(uncertain)).not.toContain("没有发出");
  },
);

it.each(["gone", "forbidden", "not_found", "unauthorized", "conflict"] as const)(
  "权限撤回 %s 后拒绝来自旧请求的资料",
  (code) => {
    for (const mode of ["compose", "append", "accept"] as const) {
      const error = new ApiFailure(code, "林禾的旧资料");
      for (const posting of [false, true]) {
        const stale = accessFailure(error, mode, posting);
        expect(stale).toEqual({ phase: "expired" });
        expect(reviewed(stale, visibleProfile(), none)).toBe(stale);
      }
    }
  },
);
