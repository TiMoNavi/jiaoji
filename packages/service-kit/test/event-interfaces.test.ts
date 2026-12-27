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
  ["roster", "match", "cleanup", "reconciliation"],
  ["roster", "api", "reconciliation", "cleanup"],
  ["roster", "event", "copyRegistrationForm", "cleanup"],
  ["signup", "notify", "managers", "report"],
  ["signup", "match", "roster", "managers"],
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
  ["match", "api", "feedbackSummary", "recommendationSource"],
  ["match", "contact", "recommendationSource", "sessionVisible"],
];

it.each(examples)("%s 给 %s 开放 %s，不开放 %s", (server, client, allowed, forbidden) => {
  expect(authorized(server, client, allowed)).toBe(true);
  expect(authorized(server, client, forbidden)).toBe(false);
});

it("清理名单须识别为指定服务，旧单进程令牌不能用来触发清理", () => {
  const check = internalGuard("roster", "api", { token: "local" });
  expect(typeof check === "function" && !check("Bearer local", "cleanup")).toBe(true);
});

it("通用旧凭据没有网关的发布姓名读取授权，仍可查普通发布状态", () => {
  const check = internalGuard("profile", "api", { token: "local" });
  expect(typeof check === "function" && !check("Bearer local", "publishedSummary")).toBe(true);
  expect(typeof check === "function" && check("Bearer local", "publishedAt")).toBe(true);
});
