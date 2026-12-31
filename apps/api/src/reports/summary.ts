import { ReportSection, type EventReport } from "@jiaoji/schema";
import { optional, type Actor, type ReportSources, type SignupReport } from "./access";
import { activityColumns } from "./tables";

function registration(
  members: SignupReport["members"],
  active: number,
  roster: { total: number; claimed: number } | null,
): ReportSection {
  return {
    title: "报名",
    metrics: [
      { label: "已入场", value: String(active) },
      { label: "待审批", value: String(members.filter((m) => m.state === "pending").length) },
      { label: "候补", value: String(members.filter((m) => m.state === "waitlisted").length) },
      ...(roster?.total
        ? [{ label: "名单认领", value: roster.claimed + " / " + roster.total }]
        : []),
    ],
  };
}

function introductions({ sent, accepted }: { sent: number; accepted: number }): ReportSection {
  // 即使发出和接受均超过阈值，它们的差也可能暴露少数人的选择。
  const protect = [sent, accepted, sent - accepted].some((n) => n !== 0 && n < 5);
  const value = (n: number) => (protect ? "少于 5" : String(n));
  return {
    title: "连接",
    metrics: [
      { label: "发出的介绍", value: value(sent) },
      { label: "接受的介绍", value: value(accepted) },
    ],
  };
}

function profiles(ids: string[], published: string[]): ReportSection {
  const reportable = new Set(published.map((id) => id.toLowerCase()));
  const count = ids.filter((id) => reportable.has(id)).length;
  return {
    title: "画像",
    metrics: [{ label: "已发布画像", value: ids.length ? count + " / " + ids.length : "0" }],
  };
}

function status(missing: boolean): ReportSection[] {
  return missing
    ? [{ title: "部分统计暂时不可用", metrics: [{ label: "更新数据", value: "请稍后重试" }] }]
    : [];
}

export async function summary(sources: ReportSources, actor: Actor): Promise<EventReport> {
  const { event_id } = actor;
  const { members } = await sources.signups.report({ event_id });
  const people = members.filter((member) => !member.organizer);
  const ids = people
    .filter((member) => member.state === "active")
    .map((member) => member.id.toLowerCase());
  const { match } = sources;
  const [published, contacts, roster, boards, feedback] = await Promise.all([
    optional("profile", () => sources.profiles.publishedUserIds({ ids })),
    optional("contact", () => sources.contacts.introductions({ event_id })),
    optional("roster", () => sources.rosters.summary({ event_id })),
    optional("activity", () => sources.activities.report(actor)),
    match ? optional("match", () => match.feedbackSummary(actor)) : null,
  ]);
  const available = boards?.tables.filter((table) => activityColumns(table.name)) ?? [];
  const missing = [published, contacts, roster, boards, feedback].some((item) => item === null);
  return {
    sections: [
      registration(people, ids.length, roster),
      ...(published ? [profiles(ids, published.ids)] : []),
      ...(boards?.sections ?? []),
      ...(contacts ? [introductions(contacts)] : []),
      ...(feedback?.sections ?? []),
      ...status(missing),
    ].map((section) => ReportSection.parse(section)),
    tables: ["报名表", ...available.map((table) => table.name)],
  };
}
