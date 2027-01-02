import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { rehearsal } from "./inbox-fixture.mjs";
import { runInbox } from "./inbox.mjs";

const clock = { attempts: 3, pause: async () => {} };

function replay(modify) {
  const { host, member, peer } = rehearsal();
  for (const user of [host, member, peer]) {
    const request = user.request;
    user.request = async (path, options) => {
      const response = await request(path, options);
      const data = structuredClone(response.data);
      modify({ user, host, peer, path, options, data });
      return { ...response, data };
    };
  }
  return runInbox(host, member, async () => peer, { clock });
}

test("主页公告发给自己或待审核的人，联调会报错", async () => {
  for (const sender of [true, false]) {
    let sent = false;
    await assert.rejects(
      replay(({ user, host, peer, path, data }) => {
        if (data?.announcement_revision === 1) sent = true;
        if (!sent || user !== (sender ? host : peer) || !path.endsWith("?limit=50")) return;
        data.items.push({
          id: randomUUID(),
          kind: "announcement",
          title: "活动有新公告",
          occurred_at: new Date().toISOString(),
          read_at: null,
        });
        data.unread_count++;
      }),
      /主页公告.*误投/,
    );
  }
});

test("邀请页不能提前公开，公开和撤下也要生效", async () => {
  for (const stage of [1, 2, 3]) {
    let count = 0;
    await assert.rejects(
      replay(({ path, options, data }) => {
        if (!path.startsWith("/api/invites/") || options.method !== "GET") return;
        if (++count === stage) data.announcement = stage === 2 ? "" : "未授权的正文";
      }),
      /主页公告.*邀请页/,
    );
  }
});

test("撤下的公告不能残留在成员首页", async () => {
  let removed = false;
  await assert.rejects(
    replay(({ path, options, data }) => {
      if (options.body?.announcement === "") removed = true;
      if (removed && path.endsWith("/home")) data.announcement = "旧公告";
    }),
    /主页公告.*成员首页残留/,
  );
});

test("只改公开范围时，原通知仍可打开且不能重置已读", async () => {
  let shared = false;
  await assert.rejects(
    replay(({ options, data }) => {
      if (options.body?.announcement_public) shared = true;
      if (!shared) return;
      const note = data?.items?.find((item) => item.kind === "announcement" && item.read_at);
      if (note) {
        note.read_at = null;
        data.unread_count++;
      }
    }),
    /主页公告.*已读状态/,
  );
});
