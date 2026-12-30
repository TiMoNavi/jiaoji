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
  ["event", "agent", "createChatDraft", "readPoster"],
  ["event", "contact", "gates", "memberHome"],
  ["event", "match", "retentionDue", "readPoster"],
  ["event", "agent", "retentionDue", "memberHome"],
  ["event", "agent", "gates", "context"],

  ["roster", "match", "cleanup", "reconciliation"],
  ["roster", "api", "reconciliation", "cleanup"],
  ["roster", "api", "summary", "copyRegistrationForm"],
  ["signup", "api", "join", "managers"],
  ["signup", "match", "roster", "managers"],
  ["contact", "api", "availableIntroductions", "incomingSource"],
  ["contact", "match", "pendingIntroductions", "list"],
  ["contact", "match", "incomingSource", "availableIntroductions"],
  ["contact", "api", "pending", "meetingSource"],
  ["contact", "profile", "connected", "incomingSource"],
  ["activity", "agent", "creationSource", "cards"],
  ["activity", "agent", "automationAccess", "report"],
  ["activity", "api", "report", "automationAccess"],
  ["activity", "match", "cards", "creationSource"],
  ["activity", "api", "report", "creationSource"],
  ["profile", "agent", "ownDraftExcerpt", "matchEvidence"],
  ["profile", "match", "publishedAt", "ownDraftExcerpt"],
  ["profile", "api", "publishedSummary", "ownDraftExcerpt"],
  ["profile", "agent", "interviewSelection", "publishedAt"],
  ["profile", "agent", "interviewSelection", "matchEvidence"],
  ["profile", "api", "publishedSummary", "interviewSelection"],
  ["profile", "match", "matchEvidence", "interviewSelection"],
  ["profile", "match", "matchEvidence", "unpublish"],
  ["profile", "agent", "publishedUserIds", "matchPage"],
  ["profile", "api", "home", "matchEvidence"],
  ["profile", "api", "publishedSummary", "matchPage"],
  ["profile", "match", "publishedAt", "publishedSummary"],
  ["profile", "agent", "publishedUserIds", "publishedSummary"],
  ["profile", "match", "publishedUserIds", "unpublish"],
  ["file", "profile", "readPhoto", "removeScope"],
  ["assistant", "api", "matchEnabled", "call"],
  ["match", "agent", "sessionVisible", "feedbackSummary"],
  ["match", "agent", "applicationFacts", "recommendationSource"],
  ["match", "agent", "skillChart", "feedbackSummary"],
  ["match", "api", "recommendationSource", "applicationFacts"],
  ["match", "api", "feedbackSummary", "skillChart"],
  ["profile", "agent", "storySources", "matchEvidence"],
  ["profile", "match", "matchPage", "storySources"],
  ["match", "api", "feedbackSummary", "applicationFacts"],
  ["match", "api", "recommendationSource", "sessionVisible"],
];

it.each(examples)("%s 给 %s 开放 %s，不开放 %s", (server, client, allowed, forbidden) => {
  expect(authorized(server, client, allowed)).toBe(true);
  expect(authorized(server, client, forbidden)).toBe(false);
});

it.each([
  ["match", "applicationFacts"],
  ["match", "skillChart"],
  ["profile", "storySources"],
  ["profile", "ownDraftExcerpt"],
  ["activity", "creationSource"],
  ["activity", "automationAccess"],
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

it("活动删除由事件解绑，其他进程都不能请求清理", () => {
  expect(authorized("agent", "event", "unbindEvent")).toBe(false);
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

it.each([
  ["event", "share", "readPoster"],
  ["roster", "event", "copyRegistrationForm"],
  ["signup", "notify", "managers"],
  ["contact", "notify", "availableIntroductions"],
  ["profile", "assistant", "publishedUserIds"],
  ["profile", "activity", "publishedUserIds"],
  ["match", "contact", "recommendationSource"],
  ["signup", "identity", "join"],
  ["contact", "match", "list"],
  ["contact", "match", "contactImage"],
  ["contact", "match", "contactSection"],
  ["contact", "match", "submitIntroduction"],
  ["contact", "match", "introductionSource"],
  ["assistant", "agent", "resolve"],
  ["assistant", "agent", "call"],
] as const)("%s 已不接受 %s 的网络请求 %s", (server, client, method) => {
  expect(authorized(server, client, method)).toBe(false);
});
it.each([
  ["signup", "join"],
  ["event", "chat"],
  ["event", "chatAccess"],
  ["event", "createChatDraft"],
  ["contact", "submitIntroduction"],
  ["contact", "pendingIntroductions"],
  ["contact", "pending"],
  ["contact", "meetingSource"],
  ["contact", "incomingSource"],
  ["contact", "introductionSource"],
  ["contact", "contactSection"],
  ["contact", "contactImage"],
  ["contact", "qrSettings"],
  ["contact", "setQrAudience"],
  ["contact", "confirmRead"],
  ["match", "recommendationSource"],
  ["notify", "settleDelivery"],
  ["notify", "summary"],
  ["activity", "cards"],
  ["activity", "teamContext"],
] as const)("%s 的 %s 必须核验调用进程名", (server, method) => {
  const guard = internalGuard(server, "api", { token: "local" });
  expect(typeof guard === "function" && !guard("Bearer local", method)).toBe(true);
});
