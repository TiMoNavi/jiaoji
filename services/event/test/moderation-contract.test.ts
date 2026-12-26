import { expect, it } from "vitest";
import {
  ContentReport,
  ContentReportPage,
  ContentReportQuery,
  CreateContentReport,
  ResolveContentReport,
} from "@jiaoji/schema";

const request_id = "84fb7022-de23-4ced-96bd-38ebff767b61";
const activity_id = "90e73a16-3384-48c4-bc15-835754b60049";
const target_id = "7077a72a-dcbe-4aa3-a6ee-14f893258552";
const post = { request_id, target_id, target_kind: "post", reason: "advertising" };
const record = {
  id: "689879c6-57fb-4e78-9863-5349e057b346",
  event_id: "c343f40b-5915-4267-b429-fd06b082baf4",
  target_id,
  target_kind: "post",
  activity_id: null,
  reason: "advertising",
  created_at: "2031-01-18T09:00:00.000Z",
  status: "pending",
  version: 1,
  resolved_at: null,
};

it("本人提交只带目标、操作号和三选一的原因，不接收举报人、联系方式或正文", () => {
  expect(CreateContentReport.parse(post)).toEqual(post);
  for (const extra of [
    { reporter_id: request_id },
    { body: "示例内容" },
    { reason: "other" },
    { activity_id },
  ]) {
    expect(CreateContentReport.safeParse({ ...post, ...extra }).success).toBe(false);
  }
});

it.each([
  ["team", "harassment"],
  ["project", "personal_data"],
])("%s 必须带所属板块编号", (target_kind, reason) => {
  const item = { ...post, target_kind, reason };
  expect(CreateContentReport.safeParse(item).success).toBe(false);
  expect(CreateContentReport.parse({ ...item, activity_id })).toEqual({ ...item, activity_id });
  expect(CreateContentReport.safeParse({ ...item, activity_id, target_id: "未指定" }).success).toBe(
    false,
  );
});

it("默认只查本人，返回记录不含举报人和处理人的编号，也不含原文", () => {
  expect(ContentReportQuery.parse({})).toEqual({ scope: "mine" });
  expect(ContentReportPage.parse({ items: [record], next_cursor: null }).items).toEqual([record]);
  for (const extra of [
    { reporter_id: request_id },
    { reviewer_id: request_id },
    { body: "示例正文" },
    { activity_id },
  ]) {
    expect(ContentReport.safeParse({ ...record, ...extra }).success).toBe(false);
  }
});

it.each([
  ["hide", "hidden"],
  ["keep", "kept"],
])("决定 %s 要求版本，终态必须带处理时间", (decision, status) => {
  const action = { request_id, version: 1, decision };
  expect(ResolveContentReport.parse(action)).toEqual(action);
  expect(ResolveContentReport.safeParse({ ...action, version: 0 }).success).toBe(false);
  const resolved = { ...record, status, version: 2 };
  expect(ContentReport.safeParse(resolved).success).toBe(false);
  expect(ContentReport.parse({ ...resolved, resolved_at: "2031-01-18T10:00:00.000Z" }).status).toBe(
    status,
  );
});
