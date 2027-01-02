import assert from "node:assert/strict";
import { test } from "node:test";
import { runProfileNeeds } from "./profile-needs.mjs";
import { fictionalActors } from "./profile-needs-fixture.mjs";

test("虚构用户在两场分别保存需要，完成发布、续写、关闭推荐和撤回", async () => {
  const { actors, seen } = fictionalActors();
  await runProfileNeeds(actors);
  const saw = (path, status, method = "GET") =>
    seen.some((row) => path.test(row.path) && row.status === status && row.method === method);
  assert.ok(saw(/first-step$/, 409, "PUT"));
  assert.ok(saw(/profile\/photos$/, 409, "POST"));
  assert.ok(saw(/profile\/photos$/, 404, "POST"));
  assert.ok(saw(/profile\/photos$/, 422, "POST"));
  assert.ok(saw(/profile\/publish$/, 409, "POST"));
  assert.ok(saw(/match\/people\//, 200));
  assert.ok(saw(/match\/people\//, 404));
  assert.ok(saw(/\/needs\/members\//, 403));
  assert.ok(saw(/\/stop$/, 200, "POST"));
  assert.ok(seen.every(({ path }) => path.startsWith("/api/") && !path.endsWith("/complete")));
});

async function failsWhen(when, tamper, reason) {
  let applied = false;
  const { actors } = fictionalActors((request, response) => {
    if (applied || !when(request, response)) return response;
    applied = true;
    return tamper(response);
  });
  await assert.rejects(runProfileNeeds(actors), (error) => {
    assert.match(error.message, reason);
    assert.doesNotMatch(error.message, /联调残留|纸舟|https?:|签发字段/);
    return true;
  });
  assert.ok(applied);
}

test("普通活动和论坛的默认可见范围不可混用", async () => {
  await failsWhen(
    (q, r) => q.method === "GET" && r.data?.default_visibility === "recommendation_only",
    (r) => {
      r.data.default_visibility = "members";
      return r;
    },
    /论坛/,
  );
});

test("本人需要泄露到发布页任意层级都能抓到", async () => {
  let privateText;
  await failsWhen(
    (q, r) => {
      if (r.data?.visibility === "recommendation_only") privateText = r.data.text;
      return (
        q.role === "guest" && q.path.endsWith("/page") && r.status === 200 && Boolean(privateText)
      );
    },
    (r) => {
      r.data.share = { preview: privateText };
      return r;
    },
    /需要/,
  );
});

test("未处理照片和已撤回外链绝不能误判为通过", async () => {
  await failsWhen(
    (q, r) => q.path.endsWith("/photos") && r.status === 409,
    () => ({ status: 200 }),
    /照片/,
  );
  let withdrawn = false;
  await failsWhen(
    (q) => {
      if (q.method === "DELETE" && q.path === "/api/me/profile") withdrawn = true;
      return withdrawn && q.role === "guest" && q.path.endsWith("/page");
    },
    () => ({ status: 200, data: {} }),
    /撤回/,
  );
});

test("停用后仍对同场成员展示、关闭推荐后仍可取旧卡都会报错", async () => {
  let stopped;
  await failsWhen(
    (q, r) => {
      if (q.path.endsWith("/stop")) stopped = r.data;
      return Boolean(stopped) && q.path.includes("/needs/members/") && r.status === 200;
    },
    (r) => {
      r.data.items.push(stopped);
      return r;
    },
    /需要/,
  );
  let paused = false;
  await failsWhen(
    (q) => {
      if (q.role === "author" && q.path.endsWith("/consents/match") && q.body.granted === false)
        paused = true;
      return paused && q.path.includes("/match/people/");
    },
    () => ({ status: 200, data: {} }),
    /推荐/,
  );
});

test("传输失败不把路径、个人资料或签发字段写入错误", async () => {
  await failsWhen(
    (q) => q.path.endsWith("/materials/uploads"),
    () => {
      throw new Error("联调残留 https://example.invalid/签发字段");
    },
    /照片/,
  );
});

test("快填者不能借已发布成员的编号读推荐卡", async () => {
  await failsWhen(
    (q) => q.role === "author" && q.path.includes("/match/people/"),
    () => ({ status: 200, data: {} }),
    /未发布|草稿/,
  );
});

test("收紧后再放宽权限，旧版外链和旧请求仍不能恢复被隐藏的事实", async () => {
  let prior;
  let tightened = false;
  await failsWhen(
    (q, r) => {
      if (q.role === "guest" && q.path.endsWith("/page") && r.status === 200 && !tightened)
        prior = r;
      if (q.method === "PATCH" && q.body?.audience === "owner") tightened = true;
      return tightened && q.role === "guest" && q.path.endsWith("/page") && Boolean(prior);
    },
    () => prior,
    /收紧/,
  );
});

test("读者只是暂停被推荐时仍能查看其他已授权成员", async () => {
  let quiet = false;
  await failsWhen(
    (q) => {
      if (q.role === "reader" && q.path.endsWith("/consents/match")) quiet = !q.body.granted;
      return quiet && q.role === "reader" && q.path.includes("/match/people/");
    },
    () => ({ status: 404 }),
    /推荐/,
  );
});

test("卡住的请求能报出步骤，恢复后也不会继续发布", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const timeout = setTimeout(release, 2000);
  const { actors, seen } = fictionalActors(async (_, r) => {
    await gate;
    return r;
  });
  try {
    await assert.rejects(runProfileNeeds(actors, 15), /耗时超限.*画像建场/);
  } finally {
    clearTimeout(timeout);
    release();
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(seen.length, 1);
});
