import { expect, it } from "vitest";
import { inspect, supported } from "../src/inspect";

it("表格扩展名不区分大小写，按文件最后一段识别", () => {
  expect(supported("报名.v2.CSV")).toBe(true);
  expect(supported("报名.csv.未知")).toBe(false);
  expect(() => inspect("报名.v2.CSV", Buffer.from("名字,方向\n小禾,设计"))).not.toThrow();
});
it("上传失败时能区分文本和非文本", () => {
  expect(() => inspect("名单.csv", Buffer.from([0, 2, 1]))).toThrow(/扩展名/);
});
