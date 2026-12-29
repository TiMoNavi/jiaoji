import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { ContactCodeKind, ContactCodeSettings } from "@jiaoji/schema";
import { CodeAudience, saveCode } from "../src/home/contact-qrs";
import { contactCount } from "../src/home/channels";

vi.mock("../../../schema/src/contact-methods", async (original) => {
  const registry = await original<{ CONTACT_METHODS: readonly unknown[] }>();
  return {
    CONTACT_METHODS: [
      ...registry.CONTACT_METHODS,
      { format: "qr", kind: "team_chat", name: "群二维码" },
    ],
  };
});
const user = randomUUID();
const kind = ContactCodeKind.parse("team_chat");
const image = { kind, revision: "demo-1", audience: "owner" as const, legacy: true };
const selected = { ...image, revision: "demo-2", audience: "connected" as const, legacy: false };
const record = (item: typeof image | typeof selected) =>
  ContactCodeSettings.parse({ user_id: user, items: [item] });
const signal = new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

it("第三种二维码单独保存也计入总数，能独立上传、删除", async () => {
  const empty = { user_id: user, items: [] };
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const result of [empty, {}, record(selected), record(selected), {}, empty])
    fetch.mockResolvedValueOnce(Response.json(result));
  vi.stubGlobal("fetch", fetch);
  expect(contactCount()).toBeNull();
  const file = new File(["example"], "group.png", { type: "image/png" });
  const codes = await saveCode(user, { kind, file }, signal);
  expect(contactCount({ codes, items: [] })).toBe(1);
  expect(fetch.mock.calls[1][0]).toBe(
    "/api/me/contact-qrs/team_chat?audience=connected&expected_user_id=" + user,
  );
  const removed = await saveCode(user, { kind }, signal);
  expect(fetch.mock.calls[4][0]).toBe("/api/me/contact-qrs/team_chat?expected_user_id=" + user);
  expect(contactCount({ codes: removed, items: [] })).toBe(0);
});

it("旧图不自动开放，点让好友看到后才提交，之后可按新种类单独选择受众", async () => {
  const change = vi.fn().mockResolvedValue(undefined);
  const codes = { pending: false, error: "", notice: "", change };
  const old = CodeAudience({ kind, codes, item: image })!;
  expect(old.props.children).toBe("让好友看到");
  expect(change).not.toHaveBeenCalled();
  old.props.onClick();
  expect(change).toHaveBeenCalledExactlyOnceWith({ item: image, audience: "connected" });
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json(record(selected)));
  vi.stubGlobal("fetch", fetch);
  await saveCode(user, change.mock.calls[0][0], signal);
  expect(fetch.mock.calls[0][0]).toBe("/api/me/contact-qrs/team_chat");
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
    expected_user_id: user,
    revision: image.revision,
    audience: "connected",
  });
  const control = CodeAudience({ kind, codes, item: selected })!;
  expect(control.props["aria-label"]).toBe("谁能看到群二维码");
  control.props.onChange("connected");
  expect(change).toHaveBeenCalledOnce();
  for (const audience of ["event", "owner"]) {
    control.props.onChange(audience);
    expect(change).toHaveBeenLastCalledWith({ item: selected, audience });
  }
});
