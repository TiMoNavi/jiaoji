import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type * as Registry from "../src/contact-methods";
import {
  CONTACT_INTERNAL,
  CONTACT_METHODS,
  CONTACT_CODE_KINDS,
  ContactCodeKind,
  ContactCodeSettings,
  ContactInput,
  ContactSectionItem,
  ProfileContactSection,
  MAX_CONTACTS,
} from "../src";

// 模拟产品只往说明中加一项，所有输入、返回和上限都必须从这份说明读取。
vi.mock("../src/contact-methods", async (original) => {
  const { CONTACT_METHODS } = await original<typeof Registry>();
  return {
    CONTACT_METHODS: [...CONTACT_METHODS, { kind: "team_chat", name: "群二维码", format: "qr" }],
  };
});

it("所有种类在路径和名称上明确，新增图片可单独保存、授权或删除", () => {
  expect(new Set(CONTACT_METHODS.map((entry) => entry.kind)).size).toBe(CONTACT_METHODS.length);
  for (const entry of CONTACT_METHODS) {
    expect(entry.kind).toMatch(/^[a-z][a-z0-9_]{0,47}$/);
    expect(entry.kind).not.toBe("settings");
    expect(entry.name.trim().length).toBeGreaterThan(0);
  }
  const id = { user_id: randomUUID(), kind: "team_chat" };
  const picture = { ...id, audience: "connected", base64: "c2FtcGxl" };
  expect(ContactCodeKind.parse(id.kind)).toBe(id.kind);
  expect(CONTACT_INTERNAL.saveQr.input.parse(picture)).toEqual(picture);
  expect(
    CONTACT_INTERNAL.setQrAudience.input.parse({ ...id, audience: "owner", revision: "r1" }),
  ).toMatchObject(id);
  expect(CONTACT_INTERNAL.removeQr.input.parse(id)).toEqual(id);
  expect(CONTACT_INTERNAL.saveQr.input.safeParse({ ...picture, kind: "undeclared" }).success).toBe(
    false,
  );
  expect(
    ContactInput.safeParse({ kind: id.kind, audience: "connected", value: "sample" }).success,
  ).toBe(false);
});

it("本人设置、状态和主页显示数量跟随说明，受限时第三种也只返回种类", () => {
  const items = CONTACT_CODE_KINDS.map(({ kind }) => ({
    kind,
    audience: "owner",
    legacy: false,
    revision: randomUUID(),
  }));
  expect(items.length).toBeGreaterThanOrEqual(3);
  expect(ContactCodeSettings.parse({ user_id: randomUUID(), items }).items).toEqual(items);
  const status = Object.fromEntries(items.map(({ kind }) => [kind, true]));
  expect(CONTACT_INTERNAL.qrStatus.output.parse(status)).toEqual(status);
  const locked = items.map(({ kind }) => ({ kind }));
  const full = [...locked, ...Array.from({ length: MAX_CONTACTS }, () => ({ kind: "email" }))];
  const guest = { state: "guest", pub_no: 1, items: full };
  expect(ProfileContactSection.parse(guest)).toEqual(guest);
  const allowed = { kind: "team_chat", ticket: randomUUID() };
  expect(ContactSectionItem.parse(allowed)).toEqual(allowed);
  expect(ProfileContactSection.safeParse({ ...guest, items: [allowed] }).success).toBe(false);
});
