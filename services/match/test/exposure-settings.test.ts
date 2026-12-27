import { expect, it } from "vitest";
import { DEFAULT_EXPOSURE, reachedPendingCap } from "../src/exposure";
import { exposureSettings } from "../src/exposure/settings";

it("未设置时使用默认值，调整两组积压阈值不影响对话和个人曝光", () => {
  expect(exposureSettings({ MATCH_PENDING_WITHOUT_MESSAGE: "" })).toEqual(DEFAULT_EXPOSURE);
  const config = exposureSettings({
    MATCH_PENDING_WITH_MESSAGE: "7",
    MATCH_PENDING_WITHOUT_MESSAGE: "12",
  });
  expect(config).toEqual({
    ...DEFAULT_EXPOSURE,
    pendingRequestCap: 7,
    pendingWithoutMessageCap: 12,
  });
  expect(reachedPendingCap({ withMessage: 6, withoutMessage: 11 }, config)).toBe(false);
  expect(reachedPendingCap({ withMessage: 7, withoutMessage: 0 }, config)).toBe(true);
  expect(reachedPendingCap({ withMessage: 0, withoutMessage: 12 }, config)).toBe(true);
});

it.each(["0", "-1", "5.1", "1e3", "Infinity", "999999999999999999999"])(
  "拒绝无效阈值 %s",
  (value) => {
    expect(() => exposureSettings({ MATCH_PENDING_WITH_MESSAGE: value })).toThrow(
      "MATCH_PENDING_WITH_MESSAGE",
    );
    expect(() => exposureSettings({ MATCH_PENDING_WITHOUT_MESSAGE: value })).toThrow(
      "MATCH_PENDING_WITHOUT_MESSAGE",
    );
  },
);
