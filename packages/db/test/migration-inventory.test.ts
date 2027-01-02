import { expect, it } from "vitest";
import { migrationUnits } from "../src/migrations";
import { SERVICE_ROLES } from "../src/roles";

it("迁移启动前逐一核验所有有表服务的打包清单", () => {
  const expected = SERVICE_ROLES.map((role) => role.schema);
  const names = migrationUnits(expected).map((unit) => unit.name);
  expect(names).toEqual(["history", "shared", ...expected.sort()]);
});

it("打包缺了服务时，在开始写库前指出具体名称", () => {
  expect(() => migrationUnits(["notify", "missing_fixture"])).toThrow(/缺少.*missing_fixture/);
});
