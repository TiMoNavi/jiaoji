import { expect, it } from "vitest";
import type { ReportSection } from "@jiaoji/schema";
import { feedbackReport } from "../src/feedback/report";

function group(size: number) {
  return new Map<string, string>(
    Array.from({ length: size }, (_, i) => ["虚构成员" + i, "入场" + i] as const),
  );
}
const meeting = (i: number, recommended = true) => ({
  userId: "虚构成员" + i,
  admissionId: "入场" + i,
  answer: "helpful" as const,
  recommended,
});
const share = (i: number) => ({
  userId: "虚构成员" + i,
  admissionId: "入场" + i,
  willingness: "yes" as const,
  saved: true,
  copied: false,
  shared: false,
});
const hidden = [{ title: "见面与分享反馈", metrics: [{ label: "分档人数", value: "少于 5" }] }];
const values = (sections: ReportSection[]) =>
  Object.fromEntries(
    sections.flatMap((section) => section.metrics.map(({ label, value }) => [label, value])),
  );

it("没人签到时分母为0，不产生比例。没写回答不算没聊", () => {
  const zero = feedbackReport(true, group(0), [meeting(1)], []);
  expect(values(zero)).toMatchObject({ 签到人数: "0", 聊过且有帮助: "0", 未回答: "0" });
  expect(JSON.stringify(zero)).not.toMatch(/%|NaN|Infinity/);
  expect(values(feedbackReport(false, group(5), [], []))).toMatchObject({
    有效成员: "5",
    未回答: "5",
    没聊: "0",
    有帮助比例: "0%",
  });
});

for (const n of [1, 4]) {
  it("正数" + n + "隐藏整组，不留下推断差额、比例和其他分组", () => {
    const records = Array.from({ length: n }, (_, i) => meeting(i));
    expect(feedbackReport(true, group(10), records, [])).toEqual(hidden);
    expect(feedbackReport(false, group(n), [], [])).toEqual(hidden);
    expect(feedbackReport(false, group(10), [], [share(0)])).toEqual(hidden);
  });
}

it("恰好5人可公开，按反馈人去重，任何一次帮助计入，推荐来源是子集", () => {
  const records = Array.from({ length: 15 }, (_, i) => meeting(i, i < 5));
  const meetings = [
    ...records.slice(0, 10),
    meeting(0),
    { ...meeting(1), answer: "not_helpful" as const },
    ...records.slice(10).map((row) => ({ ...row, answer: "not_met" as const })),
  ];
  const sections = feedbackReport(
    true,
    group(20),
    meetings,
    records.slice(0, 5).map((_, i) => share(i)),
  );
  expect(values(sections)).toMatchObject({
    签到人数: "20",
    聊过且有帮助: "10",
    其中来自推荐: "5",
    聊了没帮助: "0",
    没聊: "5",
    未回答: "5",
    有帮助比例: "50%",
    愿意分享: "5",
    成功保存: "5",
    复制链接: "0",
    确认已分享: "0",
  });
  expect(JSON.stringify(sections)).not.toMatch(/虚构成员|入场\d/);
});

it("排除非本次入场者和未签到者，不把其他回答当未回答", () => {
  const rows = Array.from({ length: 15 }, (_, i) => meeting(i));
  const meetings = rows.map((row, i) =>
    i < 5
      ? { ...row, answer: "not_helpful" as const }
      : i < 10
        ? { ...row, admissionId: "旧入场" }
        : row,
  );
  expect(values(feedbackReport(true, group(10), meetings, []))).toMatchObject({
    聊过且有帮助: "0",
    聊了没帮助: "5",
    未回答: "5",
  });
});

it("单项都不小于5，但推荐子集、分享行为或分母能反推出一人的仍隐藏", () => {
  const records = Array.from({ length: 10 }, (_, i) => meeting(i, i < 9));
  expect(feedbackReport(false, group(15), records, [])).toEqual(hidden);
  const shared = Array.from({ length: 10 }, (_, i) => ({ ...share(i), copied: i < 9 }));
  expect(feedbackReport(false, group(15), [], shared)).toEqual(hidden);
  expect(
    feedbackReport(
      false,
      group(11),
      records.map((row) => ({ ...row, recommended: false })),
      [],
    ),
  ).toEqual(hidden);
});
