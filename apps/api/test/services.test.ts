import { describe, expect, it } from "vitest";
import { enabledServices, SERVICE_NAMES } from "../src/services";

describe("按服务启动", () => {
  it("没设 SERVICES 时全部开启", () => {
    for (const value of [undefined, "", " "]) {
      expect(SERVICE_NAMES.every(enabledServices(value))).toBe(true);
    }
  });

  it("只开列出的模块", () => {
    const enabled = enabledServices("match, agent");
    expect(SERVICE_NAMES.filter(enabled)).toEqual(["match", "agent"]);
  });

  it("名字写错时启动失败", () => {
    expect(() => enabledServices("match,matc")).toThrow("matc");
  });
});
