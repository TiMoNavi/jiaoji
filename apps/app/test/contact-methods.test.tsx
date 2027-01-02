import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { CONTACT_CODE_KINDS, CONTACT_TEXT_KINDS, ContactCodeKind } from "@jiaoji/schema";
import {
  ContactForm,
  noContactQrFiles,
  noContacts,
  hasContactCode,
  saveContactQrFiles,
  saveContacts,
} from "../components/flow/intro-forms";

vi.mock("../../../packages/schema/src/contact-methods", async (original) => {
  const registry = await original<{ CONTACT_METHODS: readonly unknown[] }>();
  return {
    CONTACT_METHODS: [
      ...registry.CONTACT_METHODS,
      { format: "qr", kind: "team_chat", name: "群二维码" },
    ],
  };
});

const user = randomUUID();
const sample = new File(["synthetic"], "group.png", { type: "image/png" });
const group = ContactCodeKind.parse("team_chat");
afterEach(() => vi.unstubAllGlobals());

it("交资料自动展示所有文字和二维码种类，只选新图也算已填写", () => {
  const files = { ...noContactQrFiles, [group]: sample };
  expect(hasContactCode(noContactQrFiles)).toBe(false);
  expect(hasContactCode(files)).toBe(true);
  const html = renderToStaticMarkup(
    <ContactForm value={noContacts} qrFiles={files} onChange={vi.fn()} onQrFilesChange={vi.fn()} />,
  );
  for (const method of CONTACT_TEXT_KINDS) expect(html).toContain(method.name);
  expect(CONTACT_CODE_KINDS.length).toBeGreaterThanOrEqual(3);
  for (const { name } of CONTACT_CODE_KINDS)
    expect(html).toContain('aria-label="上传' + name + '"');
  expect(html).toContain("group.png");
  expect(html.match(/新图默认好友可见，会替换旧图/g)).toHaveLength(CONTACT_CODE_KINDS.length);
});

it("新种类按本人身份独立上传，不进文字资料，错误提示使用种类说明里的名称", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(
      Response.json({ error: { code: "forbidden", message: "请重新登录" } }, { status: 403 }),
    );
  vi.stubGlobal("fetch", request);
  const files = { [group]: sample };
  await expect(saveContacts(noContacts, user)).resolves.toEqual([]);
  await expect(saveContactQrFiles(files, user)).resolves.toEqual([]);
  await expect(saveContactQrFiles(files, user)).resolves.toEqual(["群二维码：请重新登录"]);
  expect(request).toHaveBeenCalledTimes(2);
  for (const [url, init] of request.mock.calls) {
    expect(url).toBe("/api/me/contact-qrs/team_chat?audience=connected&expected_user_id=" + user);
    expect(init).toMatchObject({ method: "PUT", body: sample, signal: expect.any(AbortSignal) });
  }
});
