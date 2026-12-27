import { afterEach, expect, it, vi } from "vitest";
import { loadMine, retryTicket, saveDraft, submitAnswers } from "../src/enrollment/data";

const record = { eventId: "55555555-1111-4111-8111-111111111111" };
const invited = { ...record, code: "FICTION" };
const packet = { version: 2, answers: [{ question_id: "project", value: "纸桥结构展" }] };
const previous = "55555555-1111-4111-8111-111111111112";
const base = "/api/events/" + record.eventId + "/roster/form/mine";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("入场后从本人记录补答，不重新报名，不携带邀请或旧答卷编号", async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({}));
  vi.stubGlobal("fetch", request);
  await loadMine(record);
  await saveDraft(record, packet);
  const ticket = retryTicket(undefined, packet, false);
  await submitAnswers(record, ticket);
  expect(request.mock.calls.map(([url]) => url)).toEqual([base, base + "/draft", base + "/submit"]);
  for (const [, init] of request.mock.calls)
    expect(new Headers(init?.headers).has("X-Invite-Code")).toBe(false);
  expect(ticket).not.toHaveProperty("correction_of");
});

it("再次申请的补正明确指向上次已提交答卷，重试沿用新号，修改目标或内容须换号", async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({}));
  vi.stubGlobal("fetch", request);
  const ticket = retryTicket(undefined, packet, false, previous);
  expect(ticket.submission_id).not.toBe(previous);
  expect(ticket.correction_of).toBe(previous);
  const retry = retryTicket(ticket, packet, false, previous);
  await submitAnswers(invited, ticket);
  await submitAnswers(invited, retry);
  expect(retry).toBe(ticket);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe(base + "/submit");
    expect(new Headers(init?.headers).get("X-Invite-Code")).toBe(invited.code);
    expect(JSON.parse(String(init?.body))).toEqual(ticket);
  }
  expect(retryTicket(ticket, packet, false, ticket.submission_id).submission_id).not.toBe(
    ticket.submission_id,
  );
  const changed = { ...packet, answers: [] };
  expect(retryTicket(ticket, changed, false, previous).submission_id).not.toBe(
    ticket.submission_id,
  );
  const fresh = retryTicket(ticket, packet, false);
  expect(fresh.submission_id).not.toBe(ticket.submission_id);
  expect(fresh).not.toHaveProperty("correction_of");
});
