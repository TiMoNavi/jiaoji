import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const base = new URL(process.env.JIAOJI_API_URL ?? "http://127.0.0.1:4000");
const userToken = process.env.JIAOJI_AGENT_DEV_TOKEN;
const serviceKey = process.env.MCP_SERVICE_KEY;
if (!userToken || !serviceKey) throw new Error("缺少本地联调凭证");
const headers = {
  Authorization: `Bearer ${userToken}`,
  "Content-Type": "application/json",
};
const id = randomUUID();
const contact = "13800138000";
const email = "synthetic-person@example.com";
const signal = AbortSignal.timeout(140000);
const response = await fetch(new URL(`/api/conversations/${id}/turns`, base), {
  method: "POST",
  headers,
  body: JSON.stringify({ text: `先调用 echo。虚构数据 ${contact}、${email}，请仅回复完成。` }),
  signal,
});
assert.equal(response.status, 200);
const events = await response.text();
assert(!events.includes(contact) && !events.includes(email));
assert(events.includes("ui.save_contact_prompt"));
assert(events.includes('"ok":true') && events.includes("test.echo"));
assert(events.includes('"finish_reason":"stop"'));

const first = events.indexOf("\n\n");
const initialEvent = events.slice(0, first);
const initialId = /^id: (\d+)$/m.exec(initialEvent)?.[1];
const initialData = /^data: (.*)$/m.exec(initialEvent)?.[1];
assert(initialId && initialData);
const replay = await fetch(new URL(`/api/conversations/${id}/stream`, base), {
  headers: { ...headers, "Last-Event-ID": initialId },
  signal,
});
assert.equal(replay.status, 200);
assert.equal(await replay.text(), events.slice(first + 2));

const { run_id: runId } = JSON.parse(initialData);
async function assertDenied(id, key, status) {
  const response = await fetch(new URL("/mcp/test", base), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "X-Run-Id": id,
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "echo", arguments: {} },
    }),
    signal,
  });
  assert.equal(response.status, status);
  if (status === 200) assert.equal((await response.json()).result.isError, true);
}
await assertDenied(randomUUID(), serviceKey, 200);
await assertDenied(runId, serviceKey, 200);
await assertDenied(runId, "invalid-service-key", 401);
console.info("回声、联系方式遮蔽、SSE 补发和委派校验通过");
