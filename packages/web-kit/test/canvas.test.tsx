import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppShell, type ShellArtifact } from "../src/components/app-shell";
import { docHtml } from "../src/components/shell/document/model";
import { makeEval } from "../src/components/shell/sheet/evaluation";
import { fromModel, setCells, toModel } from "../src/components/shell/sheet/cells";
import { insertAt, removeAt, shiftFormula } from "../src/components/shell/sheet/changes";

function page(artifact: ShellArtifact) {
  return renderToStaticMarkup(
    <AppShell
      workspace="画册交流"
      user={{ name: "小禾", email: "示例" }}
      sideCards={false}
      workArea={{ tabs: [{ artifact: "记录" }], artifacts: { 记录: artifact }, newTab: false }}
    >
      <p>活动面板</p>
    </AppShell>,
  );
}

it("文档打开时保留标题、清单状态和编辑过的内容", () => {
  const doc = { title: "一张 & 两张", bullets: ["[x] 打样", "[ ] 装订"] };
  expect(page({ doc })).toContain("记录, document");
  expect(docHtml(doc)).toContain(
    "<h1>一张 &amp; 两张</h1><ul data-check><li data-done>打样</li><li>装订</li>",
  );
  expect(docHtml({ ...doc, html: "<p>再打一次样</p>" })).toBe("<p>再打一次样</p>");
});

it("文件夹先排子目录，再列文件，保留父页", () => {
  const markup = page({ files: ["样张.pdf", { name: "成品", files: ["合订.pdf"] }] });
  expect(markup).toContain("活动面板");
  expect(markup).toContain('title="样张.pdf"');
  expect(markup.indexOf('title="成品"')).toBeGreaterThan(-1);
  expect(markup.indexOf('title="成品"')).toBeLessThan(markup.indexOf('title="样张.pdf"'));
});

it("表格按原值、公式和错误渲染，选区仍在首个数据行", () => {
  const markup = page({
    table: [
      ["数量", "加倍", "检查"],
      ["15", "=A2*2", "=1/0"],
    ],
  });
  expect(markup).toContain('aria-label="30, B2"');
  expect(markup).toContain('aria-label="#DIV/0!, C2"');
  expect(markup).toContain('aria-label="15, A2"');
});

it("引用跟随插入、撤销和相对复制，原表不变", () => {
  const initial = toModel([
    ["2", "=A1"],
    ["7", "=SUM(A1:A2)"],
  ]);
  const updated = insertAt(initial, "row", 0);
  expect(updated.data[1][1]).toBe("=A2");
  expect(initial.data[0][1]).toBe("=A1");
  expect(removeAt(updated, "row", 0, 0).data).toEqual(initial.data);
  expect(shiftFormula("=$A1+B$2+$C$4", 1, 1)).toBe("=$A2+C$2+$C$4");
});

it("粘贴后按需要扩展，保留数字样式和列宽", () => {
  const result = fromModel(
    setCells(toModel([["数量"]], { widths: [100] }), [
      { r: 1, c: 1, v: "3", s: { bold: true, format: "number" } },
    ]),
  );
  expect(result.table).toEqual([
    ["数量", ""],
    ["", "3"],
  ]);
  expect(result.sheet).toEqual({
    widths: [100],
    styles: { "1:1": { bold: true, format: "number" } },
  });
});

it("统计跳过空值，分支按需取值，循环引用停止", () => {
  const table = [
    ["8", "=SUM(A1:A3)", "=IF(TRUE,2,1/0)"],
    ["", "=AVERAGE(A1:A3)", "=C3"],
    ["4", "=COUNT(A1:A3)", "=C2"],
  ];
  const read = makeEval((row, column) => table[row]?.[column] ?? "");
  expect([read(0, 1), read(1, 1), read(2, 1)]).toEqual([12, 6, 2]);
  expect(read(0, 2)).toBe(2);
  expect(read(1, 2)).toEqual({ err: "#REF!" });
  expect(read(2, 2)).toEqual({ err: "#REF!" });
});
