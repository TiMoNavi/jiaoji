import { expect, it } from "vitest";
import { EventEdit, OwnedEvent } from "../src";

const notice = OwnedEvent.pick({
  announcement: true,
  announcement_public: true,
  announcement_revision: true,
  announcement_recipient_count: true,
});

it("旧公告缺少范围、版本和收件人数时仍可读", () => {
  expect(notice.parse({ announcement: "旧公告" })).toEqual({ announcement: "旧公告" });
  expect(EventEdit.parse({ announcement: "旧请求" })).toEqual({ announcement: "旧请求" });
});

it("主办方可以核对原版本，不能指定实际收件人数", () => {
  const patch = { announcement: "明天见", announcement_public: false, announcement_revision: 0 };
  const report = { ...patch, announcement_recipient_count: 3 };
  expect(notice.parse(report)).toEqual(report);
  expect(EventEdit.parse(report)).toEqual(patch);
  for (const invalid of [null, -1, 1.1, "1"]) {
    expect(EventEdit.safeParse({ ...patch, announcement_revision: invalid }).success).toBe(false);
    expect(notice.safeParse({ ...patch, announcement_recipient_count: invalid }).success).toBe(
      false,
    );
  }
});
