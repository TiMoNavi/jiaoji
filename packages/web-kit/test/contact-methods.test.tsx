import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { CONTACT_CODE_KINDS, ProfileData } from "@jiaoji/schema";
import { liveContact } from "../src/profile/contact-paper";
import { ProfilePaper } from "../src/profile/profile-paper";

vi.mock("../../schema/src/contact-methods", async (original) => {
  const registry = await original<{ CONTACT_METHODS: readonly unknown[] }>();
  return {
    CONTACT_METHODS: [
      ...registry.CONTACT_METHODS,
      { format: "qr", kind: "team_chat", name: "群二维码" },
    ],
  };
});
const surface = { handle: "pencil" };
const profile = ProfileData.parse({
  schemaVersion: 2,
  owner: { displayName: "画地图的同学", handle: "pencil" },
  layout: { template: "manual", blocks: [] },
  meta: { view: "event", publishedNo: 3 },
  facts: [],
});

it("只加一条说明，多张图自动列在联系栏，未授权只渲染占位，获准后提供放大入口", () => {
  const actions = { hint: vi.fn(), failed: vi.fn(), copy: vi.fn() };
  const items = CONTACT_CODE_KINDS.map(({ kind }) => ({ kind }));
  const locked = liveContact(surface, items, actions);
  const open = liveContact(
    surface,
    items.map((item) => ({ ...item, ticket: randomUUID() })),
    actions,
  );
  const render = (row: typeof locked) =>
    renderToStaticMarkup(<ProfilePaper profile={profile} liveContact={row} />);
  const before = render(locked);
  const after = render(open);
  expect(locked.qrCodes.length).toBeGreaterThanOrEqual(3);
  expect(before).toContain("群二维码，同意后可看");
  expect(before).not.toMatch(/ticket=|contacts\/images/);
  expect(after).toContain("放大群二维码");
  expect(after).toContain("/api/profiles/pencil/contacts/images/team_chat?ticket=");
  for (const code of locked.qrCodes) if ("locked" in code) code.locked();
  expect(actions.hint).toHaveBeenCalledTimes(items.length);
  expect(open.qrCodes.map((c) => c.kind)).toEqual(locked.qrCodes.map((c) => c.kind));
  expect(render(liveContact(surface, [], actions))).not.toContain("群二维码");
});
