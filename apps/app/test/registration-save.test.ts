import { afterEach, expect, it, vi } from "vitest";
import { ApiFailure } from "@jiaoji/api-client";
import {
  createAccount,
  finishContact,
  readRegistration,
  loadRegistration,
  checkInvite,
} from "../components/flow/registration/network";
import { saveRetry, readRetry } from "../components/flow/registration/draft";
import { initialForm } from "../components/flow/registration/steps";

const draft_id = "5211629a-7ede-4409-a154-cf1b98447614";
const owner = "8511629a-7ede-4409-a154-cf1b98447615";
const pending = {
  draft_id,
  policy_versions: { terms: "t1", privacy: "p1", match: "m1" },
  return_to: "/events",
};
const contact = { kind: "email" as const, value: "forest@example.test" };
const form = { ...initialForm(), ...contact, name: " 叶青 ", code: "MAP234", step: 2 as const };
const source = { owner, target: "/e/MAP234?join=1" };
const signal = new AbortController().signal;
const saved = {
  ...contact,
  id: "8511629a-7ede-4409-a154-cf1b98447616",
  audience: "connected",
  label: "",
};
const fail = (status: number, code: string) =>
  Response.json({ error: { code, message: "模拟失败" } }, { status });

function reply(...answers: Array<Response | Error>) {
  const send = vi.fn(async (_path: string, _options: RequestInit) => {
    const result = answers.shift();
    if (!result || result instanceof Error) throw new Error("offline");
    return result;
  });
  vi.stubGlobal("fetch", send);
  return send.mock.calls;
}
afterEach(() => vi.unstubAllGlobals());

it("注册只提交称呼、两份协议与本次流程标记；联系方式仅在成功后写本人渠道", async () => {
  const calls = reply(Response.json({ id: owner }), Response.json(saved, { status: 201 }));
  const registered = await createAccount(pending, form);
  expect(registered).toEqual(source);
  expect(calls).toHaveLength(1);
  await finishContact(registered, form, false);
  expect(calls.map(([path]) => path)).toEqual(["/api/auth/register", "/api/me/contacts"]);
  for (const [, request] of calls)
    expect(request).toMatchObject({ method: "POST", signal: expect.any(AbortSignal) });
  expect(JSON.parse(String(calls[0][1].body))).toEqual({
    display_name: "叶青",
    privacy_version: "p1",
    terms_version: "t1",
    draft_id,
  });
  expect(JSON.parse(String(calls[1][1].body))).toEqual({
    ...contact,
    label: "",
    audience: "connected",
    expected_user_id: owner,
  });
});

it("旧的待注册响应仍可创建账号，缺账号编号的回执不能触发联系方式写入", async () => {
  const calls = reply(Response.json({ id: owner }), Response.json({ display_name: "叶青" }));
  await createAccount({ ...pending, draft_id: undefined }, form);
  expect(JSON.parse(String(calls[0][1].body))).not.toHaveProperty("draft_id");
  await expect(createAccount(pending, form)).rejects.toThrow();
  expect(calls.map(([path]) => path)).toEqual(["/api/auth/register", "/api/auth/register"]);
});

it("联系方式补存失败后可重试，先复核当前账号与已保存条目，不重复注册或覆盖授权", async () => {
  const calls = reply(
    fail(503, "internal"),
    Response.json({ id: owner }),
    Response.json({ items: [] }),
    Response.json(saved),
  );
  await expect(finishContact(source, form, false)).rejects.toThrow();
  await finishContact(source, form, true);
  expect(calls.map(([path]) => path)).toEqual([
    "/api/me/contacts",
    "/api/account/me",
    "/api/me/contacts",
    "/api/me/contacts",
  ]);
  expect(calls.map(([, request]) => request.method)).toEqual(["POST", "GET", "GET", "POST"]);
  const duplicate = reply(Response.json({ id: owner }), Response.json({ items: [saved] }));
  await finishContact(source, form, true);
  expect(duplicate.map(([, request]) => request.method)).toEqual(["GET", "GET"]);
});

it("已切换账号不提交联系方式，输入错误、冲突或拒绝写入都不误报已保存", async () => {
  const calls = reply(Response.json({ id: draft_id }));
  await expect(finishContact(source, form, true)).rejects.toMatchObject({ code: "forbidden" });
  expect(calls).toHaveLength(1);
  const refused = reply(fail(403, "forbidden"), fail(409, "conflict"));
  await expect(finishContact(source, form, false)).rejects.toBeInstanceOf(ApiFailure);
  await expect(finishContact(source, form, false)).rejects.toBeInstanceOf(ApiFailure);
  await expect(finishContact(source, { ...form, value: "invalid" }, false)).rejects.toThrow();
  expect(refused).toHaveLength(2);
});

it("中断后只为当前已注册账号继续补存，其他账号看不到旧值", async () => {
  const data = new Map<string, string>();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
  });
  saveRetry(source, form);
  const calls = reply(
    fail(401, "unauthorized"),
    Response.json({ id: owner }),
    fail(401, "unauthorized"),
    Response.json({ id: draft_id }),
  );
  expect(await loadRegistration(signal)).toMatchObject({ recovery: source, form: contact });
  expect(await loadRegistration(signal)).toBe("expired");
  expect(readRetry()).toBeNull();
  expect(calls.every(([, request]) => request.method === "GET")).toBe(true);
});

it("邀请码查验只查活动，未通过时不注册、不报名，不将已填内容送到其他接口", async () => {
  const calls = reply(
    fail(404, "not_found"),
    Response.json({ info: { title: "田野方法会" }, join_policy: "approval" }),
    Response.json(pending),
  );
  expect(await checkInvite("XX", signal)).toMatchObject({ status: "bad" });
  expect(await checkInvite("MAP234", signal)).toMatchObject({ status: "bad" });
  expect(await checkInvite("MAP234", signal)).toMatchObject({
    status: "ok",
    title: "田野方法会",
    approval: true,
  });
  expect(await readRegistration(signal)).toEqual(pending);
  expect(calls.map(([path]) => path)).toEqual([
    "/api/invites/MAP234",
    "/api/invites/MAP234",
    "/api/auth/registration",
  ]);
  expect(JSON.stringify(calls)).not.toContain(contact.value);
});
