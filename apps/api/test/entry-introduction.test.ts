import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { session, stubEntry } from "./entry-fixture";

const path = "/api/contacts/requests";
const user_id = randomUUID();
const source = { event_id: randomUUID(), target_id: randomUUID(), recommendation_id: randomUUID() };
const proof = {
  user_id,
  ...source,
  requester_admission_id: randomUUID(),
  target_admission_id: randomUUID(),
};
const input = { ...source, message: "请教怎么改地图", request_id: randomUUID() };
const receipt = { id: randomUUID(), status: "pending", already_sent: false };
const verify = "match/recommendationSource";
const submit = "contact/submitIntroduction";
const authenticated = { "identity/authenticate": { user_id } };

function introduction(match: unknown, response: unknown = receipt) {
  const { app, requests } = stubEntry({ ...authenticated, [verify]: match, [submit]: response });
  const send = (body: unknown, headers: Record<string, string> = session) =>
    app.request(path, { method: "POST", headers, body: JSON.stringify(body) });
  return { send, requests };
}

it("推荐核对只发送本人的四个编号，正文、请求号以及入场凭据只交联系方式模块", async () => {
  const { send, requests } = introduction({ available: true, proof });
  const response = await send({ ...input, message: "  " + input.message + "  " });
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual(receipt);
  expect(requests.get(verify)).toEqual([{ user_id, ...source }]);
  expect(requests.get(submit)).toEqual([{ user_id, input, proof }]);
});

const unavailable: [string, unknown][] = [
  ["失效", { available: false, proof }],
  ["无凭据", { available: true }],
  ["旧格式", { available: true, proof: { ...source, user_id } }],
  ...["user_id", "event_id", "target_id", "recommendation_id"].map<[string, unknown]>((name) => [
    name,
    { available: true, proof: { ...proof, [name]: randomUUID() } },
  ]),
  ["已撤回", () => Response.json({ error: { code: "gone", message: "已撤回" } }, { status: 422 })],
];
it.each(unavailable)(
  "推荐%s时仍允许联系方式模块凭原号查重，不能交付错误凭据",
  async (_, invalid) => {
    const repeated = { ...receipt, already_sent: true };
    const { send, requests } = introduction(invalid, repeated);
    const response = await send(input);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(repeated);
    expect(requests.get(submit)).toEqual([{ user_id, input, proof: null }]);
  },
);

it("无凭据的新推荐仍由联系方式模块拒绝，保留原错误", async () => {
  const error = { code: "forbidden", message: "推荐已经失效，请先核对收件箱。" };
  const { send } = introduction({ available: false }, () =>
    Response.json({ error }, { status: 422 }),
  );
  const response = await send(input);
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ error });
});

it("从普通主页主动提交，缺少来源时不向找人模块提供任何数据", async () => {
  const { send, requests } = introduction(null);
  const direct = { target_id: input.target_id, message: input.message };
  expect((await send(direct)).status).toBe(201);
  expect(requests.has(verify)).toBe(false);
  expect(requests.get(submit)).toEqual([{ user_id, input: direct, proof: null }]);
});

it("会话、站点来源和严格输入检查先于推荐核验，浏览器不能附送内部凭据", async () => {
  const { send, requests } = introduction({ available: true, proof });
  expect((await send(input, { ...session, origin: "https://other.example.invalid" })).status).toBe(
    403,
  );
  expect((await send(input, { origin: session.origin })).status).toBe(401);
  for (const extra of [{ proof }, { user_id }, { message: "图".repeat(501) }]) {
    const response = await send({ ...input, ...extra });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: { message: "请检查介绍内容" } });
  }
  expect(requests.has(verify)).toBe(false);
  expect(requests.has(submit)).toBe(false);
});

it("推荐服务不可用时保留可重试提示，不放行新的推荐申请", async () => {
  const { send, requests } = introduction(() => new Response(null, { status: 500 }));
  expect((await send(input)).status).toBe(503);
  expect(requests.has(submit)).toBe(false);
});
