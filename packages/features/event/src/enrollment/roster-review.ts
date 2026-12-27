import type { RosterMapping, RosterMethod } from "@jiaoji/schema";

type Preview = { columns: string[]; sample?: string[][]; mapping: RosterMapping };

export function mappingProblem(mapping: RosterMapping, methods: RosterMethod[]) {
  const fields = Object.values(mapping);
  if (new Set(fields).size !== fields.length) return "每项只能对应一列，请检查重复选择。";
  if (!fields.includes("name")) return "请选择姓名对应的列。";
  const ready = methods.some(
    (method) =>
      method === "link" ||
      fields.includes(method === "student" || method === "student_code" ? "student_id" : method),
  );
  return ready ? "" : "请至少选择一种可用的核验方式，并对应好所需的列。";
}

function identifiers(row: string[], preview: Preview) {
  const read = (field: string) =>
    String(row[preview.columns.findIndex((key) => preview.mapping[key] === field)] ?? "").trim();
  const student = read("student_id").replace(/\.0$/, "");
  const phone = read("phone").replace(/[\s()-]/g, "");
  const email = read("email").toLowerCase();
  const keys = [student && "s" + student, phone && "p" + phone, email && "e" + email].filter(
    Boolean,
  );
  if (!keys.length && read("name")) keys.push("n" + JSON.stringify([read("name"), read("org")]));
  return keys;
}

// 预览接口只给前五行。核对原样重复，最终导入仍由名单服务校验全表。
export function duplicateRows(preview: Preview) {
  const first = new Map<string, number>();
  const duplicates = new Set<number>();
  for (const [index, row] of (preview.sample ?? []).entries()) {
    for (const key of identifiers(row, preview)) {
      const found = first.get(key);
      if (found) duplicates.add(found).add(index + 2);
      else first.set(key, index + 2);
    }
  }
  return [...duplicates].sort((a, b) => a - b);
}
