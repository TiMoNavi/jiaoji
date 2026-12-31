import {
  ROSTER_MAX_ROWS,
  type RosterImport,
  type RosterMethod,
  type RosterOverview,
} from "@jiaoji/schema";

export type Invitee = { name: string; phone: string; student: string };
type Parsed = { rows: Invitee[]; error: string; invalidLine?: number };

function phoneNumber(value: string) {
  const compact = value.replaceAll("-", "");
  if (/^1[3-9]\d{9}$/.test(compact)) return "+86" + compact;
  if (/^86[1][3-9]\d{9}$/.test(compact)) return "+" + compact;
  if (/^\+86/.test(compact)) return /^\+861[3-9]\d{9}$/.test(compact) ? compact : "";
  return /^\+[1-9]\d{6,14}$/.test(compact) ? compact : "";
}

function readPerson(line: string): Invitee | null {
  const parts = line.trim().split(/[\s,，、;；:：]+/u);
  if (parts.length < 2 || parts.length > 3) return null;
  const [name, value, proof] = parts;
  if (/^(姓名|手机号?|电话|学号)$/u.test(name)) return null;
  if (!/^[\p{L}\p{M}·.'’-]{1,40}$/u.test(name) || !/\p{L}/u.test(name)) return null;
  const labeled = /^(学号|手机(?:号)?|电话)(.*)$/u.exec(value);
  if (proof !== undefined && (!labeled || labeled[2])) return null;
  const id = proof ?? labeled?.[2] ?? value;
  const phone = labeled?.[1] === "学号" ? "" : phoneNumber(id);
  if (phone) return { name, phone, student: "" };
  if (labeled && labeled[1] !== "学号") return null;
  // 11 位号码形状相似时请本人说明用途，不能把输错的手机号当作学号。
  if (!labeled && (/^\d{11,}$/.test(id) || id.length < 4)) return null;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/.test(id) || !/\d/.test(id)) return null;
  if (/^\d+e[-+]?\d+$/i.test(id)) return null;
  return { name, phone: "", student: id };
}

export function parseInvitees(input: string): Parsed {
  const rows: Invitee[] = [];
  const seen = new Set<string>();
  for (const [index, line] of input.split(/\r\n?|\n/u).entries()) {
    if (!line.trim()) continue;
    const person = readPerson(line);
    const invalidLine = index + 1;
    if (!person)
      return {
        rows: [],
        invalidLine,
        error: "第 " + invalidLine + " 行请写姓名和正确的手机号或学号。",
      };
    const id = person.phone || person.student;
    if (seen.has(id))
      return { rows: [], invalidLine, error: "第 " + invalidLine + " 行的手机号或学号重复了。" };
    if (rows.length >= ROSTER_MAX_ROWS)
      return { rows: [], invalidLine, error: "一次最多填写 " + ROSTER_MAX_ROWS + " 人。" };
    seen.add(id);
    rows.push(person);
  }
  return { rows, error: rows.length ? "" : "请先粘贴名单，每行写姓名和手机号或学号。" };
}

function methods(rows: Invitee[]) {
  const result: RosterMethod[] = [];
  if (rows.some((person) => person.phone)) result.push("phone");
  if (rows.some((person) => person.student)) result.push("student");
  return result;
}

export function rosterPacket(rows: Invitee[], informed: boolean): RosterImport {
  if (!rows.length || !informed) throw new Error("请确认你已告知名单上的人。");
  const lines = rows.map(({ name, phone, student }) => [name, phone, student].join(","));
  const csv = ["姓名,手机,学号", ...lines].join("\r\n");
  const bytes = new TextEncoder().encode(csv);
  let data = "";
  for (let i = 0; i < bytes.length; i += 8192)
    data += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return {
    filename: "名单.csv",
    content: btoa(data),
    mapping: { 姓名: "name", 手机: "phone", 学号: "student_id" },
    methods: methods(rows),
    informed,
    admits: true,
  };
}

// 名单导入是追加。不能只看已导入行数，还要复核整份名单的用途、核验方式和每一行。
export function matchesRoster(rows: Invitee[], existing: RosterOverview, published = false) {
  if (existing.total !== rows.length || existing.entries.length !== rows.length) return false;
  if (!rows.length) return true;
  const allowed = methods(rows);
  if (
    !existing.admits ||
    (!published && (existing.claimed || existing.awaiting)) ||
    existing.methods.length !== allowed.length ||
    !allowed.every((method) => existing.methods.includes(method))
  )
    return false;
  const expected = rows
    .map((row) => JSON.stringify([row.name, row.phone.slice(-4), row.student]))
    .sort();
  const actual = existing.entries
    .map((row) => JSON.stringify([row.name, row.phone_tail ?? "", row.student_id ?? ""]))
    .sort();
  return (
    new Set(existing.entries.map((row) => row.id)).size === rows.length &&
    existing.entries.every(
      (row) => (published || row.status === "unclaimed") && !row.duties.length,
    ) &&
    expected.every((key, index) => key === actual[index])
  );
}
