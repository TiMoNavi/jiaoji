import { expect, it } from "vitest";
import { DEFAULT_EXPOSURE, reachedPendingCap } from "../src/exposure";
import { exposureSettings } from "../src/exposure/settings";

it("默认 20 条，旧配置不再分组，修改总量不影响小时和每日曝光", () => {
  expect(DEFAULT_EXPOSURE.pendingRequestCap).toBe(20);
  expect(exposureSettings({ MATCH_PENDING_LIMIT: "" })).toEqual(DEFAULT_EXPOSURE);
  const config = exposureSettings({
    MATCH_PENDING_LIMIT: "7",
    MATCH_PENDING_WITH_MESSAGE: "2",
    MATCH_PENDING_WITHOUT_MESSAGE: "12",
  });
  expect(config).toEqual({ ...DEFAULT_EXPOSURE, pendingRequestCap: 7 });
  expect(reachedPendingCap({ withMessage: 3, withoutMessage: 3 }, config)).toBe(false);
  expect(reachedPendingCap({ withMessage: 6, withoutMessage: 1 }, config)).toBe(true);
  expect(reachedPendingCap({ withMessage: 7, withoutMessage: 0 }, config)).toBe(true);
  expect(reachedPendingCap({ withMessage: 0, withoutMessage: 7 }, config)).toBe(true);
});

it.each(["0", "-1", "5.1", "1e3", "Infinity", "999999999999999999999"])(
  "拒绝无效阈值 %s",
  (value) => {
    expect(() => exposureSettings({ MATCH_PENDING_LIMIT: value })).toThrow("MATCH_PENDING_LIMIT");
  },
);
