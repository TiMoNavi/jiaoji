import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { internalGuard } from "../src";
import type { ServiceName } from "../src/callers";

function authorized(server: ServiceName, client: ServiceName, method: string) {
  const holder = "local-" + client;
  const hash = createHash("sha256").update(holder).digest("hex");
  const verify = internalGuard(server, "api", { token: "local", callers: { [client]: hash } });
  return typeof verify === "function" && verify(`Bearer ${client}.${holder}`, method);
}

const examples: Array<[ServiceName, ServiceName, string, string]> = [
  ["event", "api", "memberHome", "setPoster"],
  ["event", "share", "readPoster", "memberHome"],
  ["event", "contact", "gates", "memberHome"],
  ["event", "match", "retentionDue", "readPoster"],
  ["event", "agent", "retentionDue", "memberHome"],
  ["event", "agent", "gates", "context"],

  ["roster", "match", "cleanup", "reconciliation"],
  ["roster", "api", "reconciliation", "cleanup"],
  ["roster", "event", "copyRegistrationForm", "cleanup"],
  ["signup", "notify", "managers", "report"],
  ["signup", "match", "roster", "managers"],
  ["contact", "notify", "availableIntroductions", "incomingSource"],
  ["contact", "notify", "availableIntroductions", "list"],
  ["contact", "match", "incomingSource", "availableIntroductions"],
  ["contact", "api", "pending", "availableIntroductions"],
  ["contact", "profile", "connected", "incomingSource"],
  ["profile", "agent", "interviewSelection", "publishedAt"],
  ["profile", "agent", "interviewSelection", "matchEvidence"],
  ["profile", "api", "publishedSummary", "interviewSelection"],
  ["profile", "match", "matchEvidence", "interviewSelection"],
  ["profile", "match", "matchEvidence", "unpublish"],
  ["profile", "assistant", "publishedUserIds", "matchPage"],
  ["profile", "api", "home", "matchEvidence"],
  ["profile", "api", "publishedSummary", "matchPage"],
  ["profile", "match", "publishedAt", "publishedSummary"],
  ["profile", "assistant", "publishedUserIds", "publishedSummary"],
  ["profile", "activity", "publishedUserIds", "unpublish"],
  ["file", "profile", "readPhoto", "removeScope"],
  ["assistant", "api", "matchEnabled", "call"],
  ["match", "agent", "sessionVisible", "feedbackSummary"],
  ["match", "agent", "applicationFacts", "recommendationSource"],
  ["match", "agent", "skillChart", "feedbackSummary"],
  ["match", "contact", "recommendationSource", "applicationFacts"],
  ["match", "api", "feedbackSummary", "skillChart"],
  ["profile", "agent", "storySources", "matchEvidence"],
  ["profile", "match", "matchPage", "storySources"],
  ["match", "api", "feedbackSummary", "recommendationSource"],
  ["match", "contact", "recommendationSource", "sessionVisible"],
];

it.each(examples)("%s 给 %s 开放 %s，不开放 %s", (server, client, allowed, forbidden) => {
  expect(authorized(server, client, allowed)).toBe(true);
  expect(authorized(server, client, forbidden)).toBe(false);
});

it.each([
  ["match", "applicationFacts"],
  ["match", "skillChart"],
  ["profile", "storySources"],
] as const)("旧通用凭据不能从 %s 读取 %s", (service, method) => {
  const check = internalGuard(service, "api", { token: "local" });
  expect(typeof check === "function" && !check("Bearer local", method)).toBe(true);
});

it("清理名单须识别为指定服务，旧单进程令牌不能用来触发清理", () => {
  const check = internalGuard("roster", "api", { token: "local" });
  expect(typeof check === "function" && !check("Bearer local", "cleanup")).toBe(true);
});

it("通用旧凭据没有网关的发布姓名读取授权，仍可查普通发布状态", () => {
  const check = internalGuard("profile", "api", { token: "local" });
  expect(typeof check === "function" && !check("Bearer local", "publishedSummary")).toBe(true);
  expect(typeof check === "function" && !check("Bearer local", "interviewSelection")).toBe(true);
  expect(typeof check === "function" && check("Bearer local", "publishedAt")).toBe(true);
});

it("活动解绑只能由活动服务请求，不能让其他能读对话的服务触发清理", () => {
  expect(authorized("agent", "event", "unbindEvent")).toBe(true);
  expect(authorized("agent", "profile", "unbindEvent")).toBe(false);
  expect(authorized("agent", "api", "unbindEvent")).toBe(false);
  expect(authorized("event", "signup", "retentionDue")).toBe(false);
  expect(authorized("event", "notify", "retentionDue")).toBe(false);
});
it.each([
  ["agent", "unbindEvent"],
  ["event", "retentionDue"],
] as const)("通用旧凭据不能用 %s 触发或读取清理任务", (service, method) => {
  const check = internalGuard(service, "api", { token: "local" });
  expect(typeof check === "function" && !check("Bearer local", method)).toBe(true);
});
