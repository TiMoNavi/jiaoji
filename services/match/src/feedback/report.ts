import type {
  MeetingFeedback,
  MeetingAnswer,
  ReportSection,
  SharingFeedback,
} from "@jiaoji/schema";

interface Person {
  userId: string;
  admissionId: string;
}
type Meeting = Person & MeetingFeedback & { recommended: boolean };
type Sharing = Person & SharingFeedback;
type People = ReadonlyMap<string, string>;
const priority: Record<MeetingAnswer, number> = {
  unknown: 0,
  not_met: 1,
  not_helpful: 2,
  helpful: 3,
};

function connections(people: People, rows: readonly Meeting[]) {
  const answers = new Map<string, MeetingAnswer>();
  const recommended = new Set<string>();
  for (const { userId, admissionId, answer, recommended: fromCard } of rows) {
    if (people.get(userId) !== admissionId) continue;
    // 一个反馈人只占一档；任一次有帮助即可，来源只看真正有帮助的那次。
    const old = answers.get(userId) ?? "unknown";
    if (priority[answer] > priority[old]) answers.set(userId, answer);
    if (fromCard && answer === "helpful") recommended.add(userId);
  }
  const counts = { helpful: 0, not_helpful: 0, not_met: 0, unknown: 0 };
  for (const id of people.keys()) counts[answers.get(id) ?? "unknown"]++;
  return {
    聊过且有帮助: counts.helpful,
    其中来自推荐: recommended.size,
    聊了没帮助: counts.not_helpful,
    没聊: counts.not_met,
    未回答: counts.unknown,
  };
}

function sharing(people: People, rows: readonly Sharing[]) {
  const reports = new Map<string, Sharing>();
  for (const row of rows)
    if (people.get(row.userId) === row.admissionId) reports.set(row.userId, row);
  const actions = { 成功保存: 0, 复制链接: 0, 确认已分享: 0 };
  const will = { yes: 0, no: 0, unknown: 0 };
  for (const id of people.keys()) {
    const report = reports.get(id);
    will[report?.willingness ?? "unknown"]++;
    if (report?.saved) actions.成功保存++;
    if (report?.copied) actions.复制链接++;
    if (report?.shared) actions.确认已分享++;
  }
  return { 愿意分享: will.yes, 不愿分享: will.no, 未表态: will.unknown, ...actions };
}

function metrics(group: Record<string, number>) {
  return Object.entries(group).map(([label, count]) => ({ label, value: String(count) }));
}

function subtotals(parts: number[]) {
  let values = [0];
  for (const part of parts) values = values.concat(values.map((value) => value + part));
  return values;
}

function revealsSmallGroup(
  size: number,
  meeting: ReturnType<typeof connections>,
  actions: ReturnType<typeof sharing>,
) {
  // 先列出可由互斥分档相加得到的数字，再把独立行为及其补数一起比较。
  const values = [
    ...subtotals([
      meeting.其中来自推荐,
      meeting.聊过且有帮助 - meeting.其中来自推荐,
      meeting.聊了没帮助,
      meeting.没聊,
      meeting.未回答,
    ]),
    ...subtotals([actions.愿意分享, actions.不愿分享, actions.未表态]),
    ...[actions.成功保存, actions.复制链接, actions.确认已分享].flatMap((value) => [
      value,
      size - value,
    ]),
  ];
  const counts = [...new Set(values)].sort((a, b) => a - b);
  return counts.some((value, index) => index > 0 && value - counts[index - 1]! < 5);
}

export function feedbackReport(
  checked: boolean,
  people: People,
  answers: readonly Meeting[],
  shares: readonly Sharing[],
): ReportSection[] {
  const meeting = connections(people, answers);
  const actions = sharing(people, shares);
  const size = people.size;
  if (revealsSmallGroup(size, meeting, actions))
    return [{ title: "见面与分享反馈", metrics: [{ label: "分档人数", value: "少于 5" }] }];
  const summary = metrics({ [checked ? "签到人数" : "有效成员"]: size, ...meeting });
  if (size)
    summary.push({
      label: "有帮助比例",
      value: Math.round((1000 * meeting.聊过且有帮助) / size) / 10 + "%",
    });
  return [
    { title: "见面反馈", metrics: summary },
    { title: "主页分享", metrics: metrics(actions) },
  ];
}
