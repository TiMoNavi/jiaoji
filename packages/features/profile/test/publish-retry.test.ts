import { randomUUID } from "node:crypto";
import { newFactId } from "@jiaoji/schema";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PreviewAccount, WrongOwner } from "../src/preview-account";
import { publishProfile } from "../src/use-draft";

const summary = { fact_id: newFactId(), rev: 1, text: "画地图" };
type Body = { owner_id: string; public_page: boolean; draft_version: number; request_id: string };

beforeEach(() => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  const pending = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => pending.get(key) ?? null,
    setItem: (key: string, value: string) => pending.set(key, value),
    removeItem: (key: string) => pending.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

function server(id: string) {
  const sent: Body[] = [];
  let finished!: (value: Response) => void;
  let reads = 0;
  const versions = new Map<string, number>();
  const status = { checking: false, loseNext: false };
  const reply = () => Response.json({ id });
  const request = vi.fn(async (path: string, init: RequestInit) => {
    if (path === "/api/account/me") {
      if (++reads !== 2) return reply();
      status.checking = true;
      return new Promise<Response>((resolve) => {
        finished = resolve;
      });
    }
    if (path !== "/api/me/profile/publish" || init.method !== "POST") throw Error("意外请求");
    const body = JSON.parse(String(init.body)) as Body;
    sent.push(body);
    if (!versions.has(body.request_id)) versions.set(body.request_id, versions.size + 1);
    if (status.loseNext) {
      status.loseNext = false;
      throw Error("回执丢失");
    }
    return Response.json({
      owner_id: id,
      published_no: versions.get(body.request_id),
      public_page: body.public_page,
      draft_version: body.draft_version,
      public_profile: null,
    });
  });
  vi.stubGlobal("fetch", request);
  return { request, sent, versions, status, finish: () => finished(reply()) };
}

function openPreview() {
  const accountId = randomUUID();
  const notify = vi.fn();
  const owner = new PreviewAccount(accountId, notify);
  const stop = owner.watch()!;
  const api = server(accountId);
  function publish(selected: boolean, publicPage = false) {
    const input = {
      accountId,
      draftVersion: 7,
      publicPage,
      confirmedSummaries: selected ? [summary] : [],
    };
    return publishProfile(input, new AbortController().signal, owner);
  }
  return { ...api, publish, owner, notify, stop };
}

function visibility(hidden: boolean) {
  Object.assign(document, { hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

it.each([
  [true, true],
  [true, false],
  [false, true],
  [false, false],
])(
  "短句勾选 %s，站外公开 %s，发布已成功但最后核对中途转到后台，恢复后同一选择重试不新建版本",
  async (selected, publicPage) => {
    const page = openPreview();
    try {
      const sending = page.publish(selected, publicPage);
      await vi.waitFor(() => expect(page.status.checking).toBe(true));
      expect(page.versions.size).toBe(1);
      visibility(true);
      expect(page.request.mock.calls[2][1].signal?.aborted).toBe(true);
      visibility(false);
      await vi.waitFor(() => expect(page.notify).toHaveBeenLastCalledWith("ready"));
      page.finish();
      await expect(sending).rejects.toThrow("保持原选择");
      if (publicPage) await expect(sending).rejects.toThrow(/重新勾选.*未登录访客.*核对结果/);
      else await expect(sending).rejects.not.toThrow(/勾选|公开|未登录访客/);
      expect((await page.publish(selected, publicPage)).published_no).toBe(1);
      expect(page.sent[1]).toEqual(page.sent[0]);
      expect(page.versions.size).toBe(1);
      expect((await page.publish(selected, publicPage)).published_no).toBe(2);
      expect(page.sent[2].request_id).not.toBe(page.sent[1].request_id);
    } finally {
      page.stop();
    }
  },
);

it("旧确认只能清自己的编号，改选后还未拿到回执的操作可继续重试", async () => {
  const page = openPreview();
  try {
    const previous = page.publish(true);
    await vi.waitFor(() => expect(page.status.checking).toBe(true));
    page.status.loseNext = true;
    await expect(page.publish(false)).rejects.toThrow();
    expect(page.sent[1].request_id).not.toBe(page.sent[0].request_id);
    page.finish();
    expect((await previous).published_no).toBe(1);
    expect((await page.publish(false)).published_no).toBe(2);
    expect(page.sent[2]).toEqual(page.sent[1]);
  } finally {
    page.stop();
  }
});

it("传入其他预览的账号时，不能借当前核验提交", async () => {
  const page = openPreview();
  try {
    const other = { accountId: randomUUID(), publicPage: false, draftVersion: 7 };
    await expect(publishProfile(other, page.owner.signal, page.owner)).rejects.toThrow(WrongOwner);
    expect(page.request).not.toHaveBeenCalled();
  } finally {
    page.stop();
  }
});
