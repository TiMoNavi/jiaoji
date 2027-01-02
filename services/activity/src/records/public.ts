import { ActivityHomeModule, type ActivityView, type RecordKind } from "@jiaoji/schema";
import type { CardSnapshot } from "../cards/snapshot";
import { availability, base } from "../cards/progress";
import { publicText } from "../cards/source";
import { isUpcoming } from "../opening";
import { activeRows, fieldsFor, type Description, type Context, type Submission } from "./model";
import { answered, tally } from "./read";

type Instance = Extract<ActivityView, { kind: RecordKind }>;

function matches(view: ActivityView, kind: RecordKind): view is Instance {
  return view.kind === kind;
}

export function home(description: Description, view: ActivityView, snapshot: CardSnapshot) {
  if (!matches(view, description.kind)) throw new Error("入口与当前实例不一致");
  const { config, data } = view;
  const writable = description.collection.cardinality !== "none";
  const completed = !!data.mine.length;
  const { status, opens_at, allowed } = availability(view, snapshot, {
    completed,
    blocked: writable && !completed && !data.can_submit,
  });
  const submit = allowed && data.can_submit;
  return ActivityHomeModule.parse({
    ...base(view, status, submit ? ["view", "submit"] : ["view"]),
    kind: view.kind,
    icon: config.icon,
    opens_at,
    closes_at: config.closes_at,
  });
}

export function summary(description: Description, view: ActivityView, tool: string, now: Date) {
  if (!matches(view, description.kind) || !view.open || isUpcoming(view.config, now)) return;
  const permission = description.ai.find((item) => item.tool === tool);
  const { data } = view;
  let detail: string | undefined;
  if (permission?.read === "public" && description.collection.cardinality === "none")
    detail = data.content?.body;
  if (permission?.read === "totals" && data.count !== undefined) {
    const items = Object.entries(data.totals ?? {}).map(
      ([label, count]) => label + " " + count + " 票",
    );
    detail = ["共 " + data.count + " 份", ...items].join("，");
  }
  if (!detail) return;
  return {
    items: [
      { title: publicText(view.title).slice(0, 30), detail: publicText(detail).slice(0, 500) },
    ],
  };
}

function reportRows(description: Description, context: Context, rows: Submission[]) {
  const { collection, columns } = description;
  const fields = fieldsFor(collection, context.config);
  if (collection.fields === "options")
    return Object.entries(tally(rows, context.config.options ?? [])).map(([option, count]) => [
      option,
      String(count),
    ]);
  // 问卷和非公开登记只能给出按题统计，不能通过下载倒推出某个人的答案。
  if (collection.visibility !== "members")
    return fields.map((field) => [field.label, String(answered(rows, field))]);
  const ids =
    collection.exportFields ??
    columns.map((title) => fields.find((field) => field.label === title)?.id);
  return rows.map((row) =>
    ids.map((id) => {
      const value = id && row.values[id];
      return Array.isArray(value) ? value.join("、") : (value ?? "");
    }),
  );
}

export function report(description: Description, context: Context) {
  const rows = activeRows(context.state, context.admissions);
  const metrics = [{ label: "有效提交", value: String(rows.length) }];
  const columns = [...description.columns];
  if (!columns.length) return { metrics };
  const data = reportRows(description, context, rows);
  return {
    metrics,
    table: { columns, rows: data.map((row) => columns.map((_, index) => row[index] ?? "")) },
  };
}
