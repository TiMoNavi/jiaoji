import type { ReportTable } from "@jiaoji/schema";
import { redactContacts } from "@jiaoji/server";

const identifier = /[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i;

function printable(value: string) {
  const normalized = value.normalize("NFKC").replace(/\p{Cf}/gu, "");
  if (identifier.test(normalized) || redactContacts(normalized).items.length) return "已隐藏";
  const dangerous = /^[\p{Cc}\s]*[=+@-]/u.test(normalized) || /^[\t\n\r]/.test(normalized);
  return (dangerous ? "'" : "") + value;
}

/** 每个格子都作为文本写入。开头的隐藏字符和全角公式符号也需要防护。 */
function cell(value: string) {
  return '"' + printable(value).replaceAll('"', '""') + '"';
}

export function toCsv(table: ReportTable) {
  return (
    "\uFEFF" + [table.columns, ...table.rows].map((row) => row.map(cell).join(",")).join("\r\n")
  );
}
