import type { RosterRuntime } from "./runtime";
import {
  ROSTER_MAX_BYTES,
  type RosterField,
  type RosterImport,
  type RosterIssue,
  type RosterMapping,
  type RosterPrefill,
} from "@jiaoji/schema";
import { classColumn, validClassName } from "./class-name";
import { readSheet } from "../sheet";
import type { Duty, RosterDeps } from "./types";
import { AppError } from "@jiaoji/server";

function validateMapping(columns: string[], mapping: RosterMapping) {
  const names = new Set(columns.filter(Boolean));
  const fields = Object.values(mapping);
  if (Object.keys(mapping).some((key) => !names.has(key)))
    throw new AppError("validation_failed", "列名和当前表格不一致，请重新选择对应的列");
  if (new Set(fields).size !== fields.length)
    throw new AppError("validation_failed", "一个字段只能对应一列，请重新选择");
  if (
    Object.entries(mapping).some(
      ([header, field]) => classColumn.test(header) && field !== "class_name",
    )
  )
    throw new AppError("validation_failed", "班级只用于对账，请选班级或忽略这一列");
  if (!fields.includes("name")) throw new AppError("validation_failed", "请选择姓名对应的列");
}

/** 按表格内容得出每一行要存的东西；有问题的行单独报出来 */
export async function parse(runtime: RosterRuntime, input: RosterImport) {
  const { identity } = runtime;

  const { columns, rows } = readSheet(input.filename, decode(input.content));
  validateMapping(columns, input.mapping);
  const read = rows.map((row) => {
    const cells: Partial<Record<RosterField, string>> = {};
    columns.forEach((column, index) => {
      const field = Object.hasOwn(input.mapping, column) ? input.mapping[column] : undefined;
      if (field && row[index]) cells[field] = row[index]!;
    });
    return cells;
  });
  const digests = await identity.digest({
    phones: read.map((cells) => (cells.phone && cells.phone.length <= 40 ? cells.phone : "")),
    emails: read.map((cells) => (cells.email && cells.email.length <= 200 ? cells.email : "")),
  });
  const issues: RosterIssue[] = [];
  const checks = { digests, issues, methods: input.methods, initial: Boolean(input.initial_setup) };
  const prepared = read.flatMap((cells, index) =>
    importRow(cells, index, checks).map((item) => ({ row: index + 2, item })),
  );
  const good = distinctRows(prepared, issues);
  return { good, issues: issues.sort((a, b) => a.row - b.row) };
}

const DUTY_NAMES: Record<string, Duty> = {
  工作人员: "staff",
  staff: "staff",
  评委: "judge",
  judge: "judge",
  嘉宾: "guest",
  guest: "guest",
};

const SUGGESTIONS: [RegExp, RosterField][] = [
  [classColumn, "class_name"],
  [/姓名|名字|^name$/i, "name"],
  [/手机|电话|phone|mobile/i, "phone"],
  [/邮箱|邮件|e-?mail/i, "email"],
  [/学号|工号|student/i, "student_id"],
  [/角色|身份|role|duty/i, "duty"],
  [/学院|单位|机构|公司|学校/, "org"],
  [/专业|年级/, "major"],
  [/职务|职称|头衔|title/i, "title"],
  [/简介|介绍/, "intro"],
  [/研究|方向|兴趣/, "research"],
  [/能提供|擅长|技能/, "offer"],
];

export function suggest(columns: string[]): RosterMapping {
  const taken = new Set<RosterField>();
  const mapping: RosterMapping = {};
  for (const column of columns) {
    const field = SUGGESTIONS.find(([pattern, f]) => !taken.has(f) && pattern.test(column))?.[1];
    if (!field) continue;
    taken.add(field);
    mapping[column] = field;
  }
  return mapping;
}

export const decode = (content: string) => {
  const bytes = Buffer.from(content, "base64");
  if (bytes.length > ROSTER_MAX_BYTES) throw new AppError("payload_too_large", "文件最多 5 MB");
  return bytes;
};

const list = (value: string) =>
  value
    .split(/[、,，;；\n]/)
    .map((item) => item.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 20);

function prefillOf(cells: Partial<Record<RosterField, string>>): RosterPrefill {
  return {
    name: (cells.name ?? "").slice(0, 40),
    role: [cells.org, cells.major, cells.title].filter(Boolean).join(" ").slice(0, 120),
    skills: list(cells.offer ?? ""),
    interests: list(cells.research ?? ""),
    material: (cells.intro ?? "").slice(0, 2000),
  };
}

type ImportedCells = Partial<Record<RosterField, string>>;

function reachableBy(
  methods: RosterImport["methods"],
  phoneDigest: string | null,
  emailDigest: string | null,
  studentId: string | null,
) {
  // 主办方开的方式里，至少有一种能认出这一行
  return methods.some(
    (method) =>
      method === "link" ||
      (method === "phone" && phoneDigest) ||
      (method === "email" && emailDigest) ||
      ((method === "student" || method === "student_code") && studentId),
  );
}

function importKey(
  cells: ImportedCells,
  studentId: string | null,
  phoneDigest: string | null,
  emailDigest: string | null,
) {
  return studentId
    ? `s:${studentId}`
    : phoneDigest
      ? `p:${phoneDigest}`
      : emailDigest
        ? `e:${emailDigest}`
        : `n:${cells.name}|${cells.org ?? ""}`;
}

type RowChecks = {
  digests: Awaited<ReturnType<RosterDeps["identity"]["digest"]>>;
  issues: RosterIssue[];
  methods: RosterImport["methods"];
  initial: boolean;
};

function initialIdentity(cells: ImportedCells) {
  const id = cells.student_id;
  return (
    cells.name &&
    cells.name.length <= 40 &&
    /\p{L}/u.test(cells.name) &&
    !/\p{C}/u.test(cells.name) &&
    (id ? /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(id) && /\d/.test(id) : cells.phone)
  );
}

function studentIdIssue(studentId: string | null) {
  if (!studentId) return;
  if (studentId.length > 40) return "学号超过 40 个字符，请核对后再导入";
  if (/^\d+(\.\d+)?e[+-]?\d+$/i.test(studentId))
    return "学号被表格改成了科学计数法，把这一列设成文本再导";
}

function importRow(cells: ImportedCells, index: number, checks: RowChecks) {
  const { digests, issues, methods, initial } = checks;
  const row = index + 2;
  const fail = (message: string) => {
    issues.push({ row, message });
    return [];
  };
  const phoneDigest = digests.phones[index] ?? null;
  const emailDigest = digests.emails[index] ?? null;
  if (!cells.name) return fail("没有姓名");
  if (initial && !initialIdentity(cells)) return fail("请写姓名和正确的手机号或学号");
  if (cells.class_name && !validClassName(cells.class_name))
    return fail("班级请填写 80 字以内的名称，不要写联系方式、换行或公式");
  if (cells.phone && !phoneDigest) return fail("手机号格式不对");
  if (cells.email && !emailDigest) return fail("邮箱格式不对");
  const studentId = cells.student_id?.replace(/\.0$/, "") ?? null;
  const problem = studentIdIssue(studentId);
  if (problem) return fail(problem);
  const duties = list(cells.duty ?? "").filter((name) => !["成员", "参与者"].includes(name));
  const unknown = duties.find((name) => !Object.hasOwn(DUTY_NAMES, name.toLowerCase()));
  if (unknown) return fail(`角色“${unknown}”不能通过名单发放`);
  const reachable = reachableBy(methods, phoneDigest, emailDigest, studentId);
  if (!reachable) return fail("按所选的核验方式认不出这个人");
  const identityKey = importKey(cells, studentId, phoneDigest, emailDigest);
  return [
    {
      identityKey,
      studentId,
      className: cells.class_name ?? null,
      phoneDigest,
      phoneTail: phoneDigest ? cells.phone!.replace(/\D/g, "").slice(-4) : null,
      emailDigest,
      duties: [...new Set(duties.map((name) => DUTY_NAMES[name.toLowerCase()]!))],
      prefill: prefillOf(cells),
    },
  ];
}

type IncomingRow = ReturnType<typeof importRow>[number];
type Identifiers = Pick<IncomingRow, "identityKey" | "studentId" | "phoneDigest" | "emailDigest">;

export function identifiers(row: Identifiers) {
  const keys = new Set([row.identityKey]);
  if (row.studentId) keys.add("s:" + row.studentId);
  if (row.phoneDigest) keys.add("p:" + row.phoneDigest);
  if (row.emailDigest) keys.add("e:" + row.emailDigest);
  return [...keys];
}

// 不能保留重复项里的第一人。相同联系方式可能指向同一份资料以外的其它行。
function distinctRows(prepared: { row: number; item: IncomingRow }[], issues: RosterIssue[]) {
  const counts = new Map<string, number>();
  for (const { item } of prepared) {
    for (const key of identifiers(item)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return prepared.flatMap(({ row, item }) => {
    if (identifiers(item).every((key) => counts.get(key) === 1)) return [item];
    issues.push({ row, message: "名单中有重复的学号、手机号、邮箱或姓名和单位组合，请核对后重导" });
    return [];
  });
}
