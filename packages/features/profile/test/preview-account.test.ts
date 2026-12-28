import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LOGOUT_SIGNAL } from "@jiaoji/web-kit/lib/session";
import { newFactId } from "@jiaoji/schema";
import { PreviewAccount, WrongOwner } from "../src/preview-account";
import { readChoice, saveChoice } from "../src/match-consent";
import { checkedDraft, publishProfile, type DraftView } from "../src/use-draft";

const first = randomUUID();
const second = randomUUID();
const choice = { fact_id: newFactId(), rev: 1, text: "画地图" };
const me = (id: string) => Response.json({ id, display_name: "虚构同名" });
const permission = (owner_id?: string, enabled = false) =>
  Response.json({
    owner_id,
    policy_versions: { match: "m1" },
    consents: [{ purpose: "match", revokedAt: enabled ? null : "2031-09-16" }],
  });

function setup() {
  const notify = vi.fn();
  const owner = new PreviewAccount(first, notify);
  const stop = owner.watch()!;
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  return { owner, notify, fetch, stop };
}
function logout() {
  window.dispatchEvent(
    Object.assign(new Event("storage"), { key: LOGOUT_SIGNAL, newValue: "123" }),
  );
}
function visible(shown: boolean) {
  Object.assign(document, { hidden: !shown });
  document.dispatchEvent(new Event("visibilitychange"));
}
beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
});
afterEach(() => vi.unstubAllGlobals());

it("同名同版的其他草稿、缺失本人字段、伪造非 UUID 都不能作为本人预览", () => {
  const data = { draft_version: 7, profile: { owner: { displayName: "虚构同名" } } };
  for (const owner_id of [undefined, second, "unknown"])
    expect(() => checkedDraft(first, { ...data, owner_id } as DraftView)).toThrow(WrongOwner);
  expect(() => checkedDraft("unknown", { owner_id: "unknown" } as DraftView)).toThrow(WrongOwner);
  const own = { ...data, owner_id: first } as DraftView;
  expect(checkedDraft(first, own)).toBe(own);
});

it.each([false, true])("短句勾选状态 %s 不接收其他账号或缺少归属的发布回执", async (selected) => {
  const { fetch, stop } = setup();
  try {
    for (const owner_id of [second, undefined]) {
      fetch.mockResolvedValueOnce(
        Response.json({ owner_id, public_page: false, draft_version: 7, published_no: 1 }),
      );
      const confirmedSummaries = selected ? [choice] : [];
      await expect(
        publishProfile({
          accountId: first,
          draftVersion: 7,
          publicPage: false,
          confirmedSummaries,
        }),
      ).rejects.toThrow(WrongOwner);
      const body = JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body));
      expect(body.owner_id).toBe(first);
      expect(body.confirmed_summaries ?? []).toEqual(confirmedSummaries);
    }
  } finally {
    stop();
  }
});

it("授权读取核对本人，已发布后直接开启和撤销都提交本人编号", async () => {
  const { fetch, owner, stop } = setup();
  try {
    for (const id of [second, undefined]) {
      fetch.mockResolvedValueOnce(permission(id));
      await expect(readChoice(owner, owner.signal)).rejects.toThrow(WrongOwner);
    }
    for (const granted of [true, false]) {
      fetch
        .mockResolvedValueOnce(permission(first, !granted))
        .mockResolvedValueOnce(me(first))
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(me(first));
      const current = await readChoice(owner, owner.signal);
      const save = vi.fn();
      await saveChoice(current, granted, save);
      const [path, init] = fetch.mock.calls.at(-2)!;
      expect(path).toBe("/api/account/consents/match");
      expect(init?.method).toBe("PATCH");
      expect(JSON.parse(String(init?.body))).toEqual({
        owner_id: first,
        granted,
        ...(granted ? { policy_version: "m1" } : {}),
      });
      expect(save).toHaveBeenCalledWith({ saved: granted, selected: null });
    }
  } finally {
    stop();
  }
});

it("没有存储通知也会在提交前核对，同名其他账号不能继续写入已有画像的推荐设置", async () => {
  for (const enabled of [true, false]) {
    const { fetch, owner, stop, notify } = setup();
    fetch.mockResolvedValueOnce(permission(first, enabled)).mockResolvedValueOnce(me(second));
    const current = await readChoice(owner, owner.signal);
    await expect(saveChoice(current, !enabled, vi.fn())).rejects.toThrow();
    expect(fetch.mock.calls.every(([, request]) => request?.method === "GET")).toBe(true);
    expect(notify).toHaveBeenLastCalledWith("changed");
    stop();
  }
});

it("重新聚焦、恢复前台和缓存返回时先遮住旧资料，等待期间不提交，同账号保留同一预览", async () => {
  const { fetch, owner, stop, notify } = setup();
  const lifetime = owner.signal;
  try {
    for (const reenter of [
      () => window.dispatchEvent(new Event("focus")),
      () => {
        visible(false);
        visible(true);
      },
      () => {
        window.dispatchEvent(new Event("pagehide"));
        window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
      },
    ]) {
      fetch.mockResolvedValueOnce(me(first));
      reenter();
      expect(notify).toHaveBeenLastCalledWith("checking");
      const submit = vi.fn();
      await expect(owner.write(lifetime, submit)).rejects.toThrow();
      expect(submit).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith("ready"));
      expect(owner.signal).toBe(lifetime);
      expect(lifetime.aborted).toBe(false);
    }
  } finally {
    stop();
  }
});

it("重新聚焦时的晚到成功响应不能盖过下一次换号或核对失败", async () => {
  for (const result of ["changed", "failed"]) {
    const { fetch, owner, stop, notify } = setup();
    let done!: (response: Response) => void;
    fetch.mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve;
      }),
    );
    window.dispatchEvent(new Event("focus"));
    visible(false);
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
    if (result === "changed") fetch.mockResolvedValueOnce(me(second));
    else fetch.mockRejectedValueOnce(Error("连接失败"));
    visible(true);
    await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith(result));
    done(me(first));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(owner.signal.aborted).toBe(true);
    expect(notify).not.toHaveBeenCalledWith("ready");
    stop();
  }
});

it("真正退出后立即终止起草或发布，即使后台迟到成功也不交付", async () => {
  const { fetch, owner, stop, notify } = setup();
  fetch.mockResolvedValueOnce(me(first));
  let finish!: (value: string) => void;
  const submit = vi.fn(
    (_signal: AbortSignal) =>
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
  );
  const pending = owner.write(owner.signal, submit);
  await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
  logout();
  expect(notify).toHaveBeenLastCalledWith("changed");
  expect(submit.mock.calls[0][0].aborted).toBe(true);
  finish("旧回执");
  await expect(pending).rejects.toThrow();
  window.dispatchEvent(new Event("focus"));
  expect(fetch).toHaveBeenCalledOnce();
  stop();
});

it("两个窗口同时可见，第一次复焦的回包不能覆盖第二次复焦", async () => {
  const { fetch, owner, stop, notify } = setup();
  let done!: (response: Response) => void;
  fetch
    .mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve;
      }),
    )
    .mockResolvedValueOnce(me(second));
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("blur"));
  window.dispatchEvent(new Event("focus"));
  expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  done(me(first));
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith("changed"));
  expect(owner.signal.aborted).toBe(true);
  expect(notify).not.toHaveBeenCalledWith("ready");
  stop();
});
