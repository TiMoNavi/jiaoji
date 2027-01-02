import { expect, it } from "vitest";
import { readSheet } from "../src/sheet";

it("去掉表头 BOM 和空行，保留引号里的逗号、换行和双引号", () => {
  const csv = '\uFEFF姓名, 备注 \r\n\r\n小禾,"方向,偏好\n""画册"""\r\n';
  expect(readSheet("嘉宾.CSV", Buffer.from(csv))).toEqual({
    columns: ["姓名", "备注"],
    rows: [["小禾", '方向,偏好\n"画册"']],
  });
});
it("只有表头的文件提示没有数据", () => {
  expect(() => readSheet("参会.csv", Buffer.from("姓名,方向\n , "))).toThrow("表里没有数据");
});
