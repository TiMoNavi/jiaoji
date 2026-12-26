import type { RosterRuntime } from "./runtime";
import {
  ROSTER_MAX_BYTES,
  type RosterField,
  type RosterImport,
  type RosterIssue,
  type RosterMapping,
  type RosterPrefill,
} from "@jiaoji/schema";
import { readSheet } from "../sheet";
import type { Duty, RosterDeps } from "./types";
import { AppError } from "@jiaoji/server";

/** 按表格内容得出每一行要存的东西；有问题的行单独报出来 */
export async function parse(runtime: RosterRuntime, input: RosterImport) {
  const { identity } = runtime;

  const { columns, rows } = readSheet(input.filename, decode(input.content));
  const read = rows.map((row) => {
    const cells: Partial<Record<RosterField, string>> = {};
    columns.forEach((column, index) => {
      const field = input.mapping[column];
      if (field && row[index]) cells[field] = row[index]!;
    });
    return cells;
  });
  const digests = await identity.digest({
    phones: read.map((cells) => (cells.phone ?? "").slice(0, 40)),
    emails: read.map((cells) => (cells.email ?? "").slice(0, 200)),
  });
  const issues: RosterIssue[] = [];
  const seen = new Set<string>();
  const checks = { digests, issues, seen, methods: input.methods };
  const good = read.flatMap((cells, index) => importRow(cells, index, checks));
  return { good, issues };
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
  [/姓名|名字|^name$/i, "name"],
  [/手机|电话|phone|mobile/i, "phone"],
  [/邮箱|邮件|e-?mail/i, "email"],
  [/学号|工号|student/i, "student_id"],
  [/角色|身份|role|duty/i, "duty"],
  [/学院|单位|机构|公司|学校/, "org"],
  [/专业|年级|班级/, "major"],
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
  seen: Set<string>;
  methods: RosterImport["methods"];
};

function importRow(
  cells: ImportedCells,
  index: number,
  { digests, issues, seen, methods }: RowChecks,
) {
  const row = index + 2;
  const fail = (message: string) => {
    issues.push({ row, message });
    return [];
  };
  const phoneDigest = digests.phones[index] ?? null;
  const emailDigest = digests.emails[index] ?? null;
  if (!cells.name) return fail("没有姓名");
  if (cells.phone && !phoneDigest) return fail("手机号格式不对");
  if (cells.email && !emailDigest) return fail("邮箱格式不对");
  const studentId = cells.student_id?.replace(/\.0$/, "").slice(0, 40) ?? null;
  if (studentId && /^\d(\.\d+)?e\+?\d+$/i.test(studentId)) {
    return fail("学号被表格改成了科学计数法，把这一列设成文本再导");
  }
  const duties = list(cells.duty ?? "").filter((name) => !["成员", "参与者"].includes(name));
  const unknown = duties.find((name) => !DUTY_NAMES[name.toLowerCase()]);
  if (unknown) return fail(`角色“${unknown}”不能通过名单发放`);
  const reachable = reachableBy(methods, phoneDigest, emailDigest, studentId);
  if (!reachable) return fail("按所选的核验方式认不出这个人");
  const identityKey = importKey(cells, studentId, phoneDigest, emailDigest);
  if (seen.has(identityKey)) return fail("和前面的行重复");
  seen.add(identityKey);
  return [
    {
      identityKey,
      studentId,
      phoneDigest,
      phoneTail: phoneDigest ? cells.phone!.replace(/\D/g, "").slice(-4) : null,
      emailDigest,
      duties: [...new Set(duties.map((name) => DUTY_NAMES[name.toLowerCase()]!))],
      prefill: prefillOf(cells),
    },
  ];
}
