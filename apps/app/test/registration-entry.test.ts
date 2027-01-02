import { afterEach, expect, it, vi } from "vitest";
import { readRegistration } from "../components/flow/use-registration";
import {
  noContactQrFiles,
  noContacts,
  saveContactQrFiles,
  saveContacts,
} from "../components/flow/intro-forms";

const signal = new AbortController().signal;
const viewer = "e2b80043-c46c-481c-8bff-f5d5b5873599";
const registration = {
  return_to: "/e/map234?join=1",
  policy_versions: { privacy: "v1", terms: "v1", match: "v1" },
};
afterEach(() => {
  vi.unstubAllGlobals();
});

function reply(...responses: Array<Response | Error>) {
  const fetch = vi.fn(async (_path: string, _options: RequestInit) => {
    const result = responses.shift();
    if (result instanceof Error) throw result;
    if (!result) throw new Error("多余调用");
    return result;
  });
  vi.stubGlobal("fetch", fetch);
  return fetch.mock.calls;
}

it("注册只把确切的未登录错误视为过期", async () => {
  const calls = reply(
    Response.json({ error: { code: "unauthorized", message: "注册已过期" } }, { status: 401 }),
  );
  expect(await readRegistration(signal)).toBe("expired");
  expect(calls[0][0]).toBe("/api/auth/registration");
  expect(calls[0][1].signal).toBeInstanceOf(AbortSignal);
});
it("服务繁忙或暂时断网可以原位重读，仍回到原活动", async () => {
  const offline = new Error("offline");
  const busy = Response.json(
    { error: { code: "internal", message: "模拟服务繁忙" } },
    { status: 503 },
  );
  const calls = reply(busy, offline, Response.json(registration));
  await expect(readRegistration(signal)).rejects.toThrow("模拟服务繁忙");
  await expect(readRegistration(signal)).rejects.toThrow("网络连接失败");
  expect(await readRegistration(signal)).toEqual({
    ...registration,
    return_to: "/e/MAP234?join=1",
  });
  expect(calls.map(([, options]) => options.method)).toEqual(["GET", "GET", "GET"]);
});
it("服务端若未返回所需的同意版本，不能直接进入填写", async () => {
  reply(Response.json({ return_to: "/go" }));
  await expect(readRegistration(signal)).rejects.toThrow();
});
it("不填联系方式与二维码不产生写入", async () => {
  const calls = reply();
  expect(await saveContacts(noContacts, viewer)).toEqual([]);
  expect(await saveContactQrFiles(noContactQrFiles, viewer)).toEqual([]);
  expect(calls).toHaveLength(0);
});
it("只新增本人填写的渠道，默认限于交换后可见，已存在时不覆盖授权", async () => {
  const conflict = Response.json(
    { error: { code: "conflict", message: "已经添加过了" } },
    { status: 409 },
  );
  const calls = reply(Response.json({}), conflict);
  const fields = { ...noContacts, email: "hello@example.test" };
  expect(await saveContacts(fields, viewer)).toEqual([]);
  expect(await saveContacts(fields, viewer)).toEqual(["邮箱：已经添加过了"]);
  expect(await saveContacts(fields, "")).toEqual([expect.stringContaining("账号")]);
  expect(calls).toHaveLength(2);
  for (const [path, options] of calls) {
    expect(path).toBe("/api/me/contacts");
    expect(options.method).toBe("POST");
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(options.body))).toEqual({
      kind: "email",
      label: "",
      value: fields.email,
      audience: "connected",
      expected_user_id: viewer,
    });
  }
});
it("新图明确选择好友可见，只送本人二维码接口，不参与 AI 资料处理", async () => {
  const calls = reply(Response.json({}));
  const file = new File(["synthetic"], "sample.png", { type: "image/png" });
  expect(await saveContactQrFiles({ ...noContactQrFiles, wechat: file }, viewer)).toEqual([]);
  expect(calls).toHaveLength(1);
  expect(calls[0][0]).toBe(
    "/api/me/contact-qrs/wechat?audience=connected&expected_user_id=" + viewer,
  );
  expect(calls[0][1]).toMatchObject({ method: "PUT", body: file, signal: expect.any(AbortSignal) });
});
it("预期的账号无效时不上传二维码", async () => {
  const calls = reply();
  const social = new File(["synthetic"], "sample.png", { type: "image/png" });
  expect(await saveContactQrFiles({ ...noContactQrFiles, social }, "")).toEqual([
    expect.stringContaining("账号"),
  ]);
  expect(calls).toHaveLength(0);
});
