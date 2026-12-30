import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { draftsFor, findDraft } from "@jiaoji/schema";
import { CreationPanel } from "../src/creation-draft";
import { DraftReview } from "../src/creation-draft/review";
import { requestDraft, verifiedFields } from "../src/creation-draft/request";

vi.mock("../../schema/src/generated/extensions/catalog", async (importOriginal) => {
  const catalog = await importOriginal<{ draftData: Record<string, object> }>();
  return {
    ...catalog,
    draftData: {
      ...catalog.draftData,
      speaker_intro: { ...catalog.draftData.event, id: "speaker_intro", title: "讲者介绍" },
    },
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("三种起草都只给核对入口，未点按钮不请求资料、不写数据；只有获准的宿主能选本人介绍", () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const apply = vi.fn();
  for (const host of ["event", "team", "project"] as const) {
    const panel = renderToStaticMarkup(
      <CreationPanel host={host} placeholder="说一句" apply={apply} />,
    );
    expect(panel).toContain("说一句话，让 AI 起草");
    expect(panel).toContain("直接在下方填写");
    expect(panel.includes("我已发布的公开介绍")).toBe(host === "team");
    expect(panel).not.toContain('type="submit"');
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect(apply).not.toHaveBeenCalled();
});

it("逐项标明来源，非本人原句和未声明字段不出现在核对表", () => {
  const spec = findDraft("project")!;
  const input = { id: spec.id, idea: "只是原型" };
  const fields = verifiedFields(spec, input, {
    id: spec.id,
    fields: [
      { key: "title", value: "纸桥", origin: "ai" },
      { key: "progress", value: input.idea, origin: "said", quote: input.idea },
      { key: "gaps", value: "未说过", origin: "said", quote: "未说过" },
      { key: "contributions", value: "未经确认", origin: "ai" },
    ],
  });
  const apply = vi.fn();
  const ui = renderToStaticMarkup(
    <DraftReview spec={spec} fields={fields} apply={apply} dismiss={() => {}} />,
  );
  expect(ui).toContain("你说的");
  expect(ui).toContain("AI 起草");
  expect(ui).not.toMatch(/未经确认|未说过/);
  expect(apply).not.toHaveBeenCalled();
});

it("同宿主新增说明后自动出现选择入口，传真实声明编号且不走旧请求", async () => {
  const source = findDraft("event")!;
  const extra = findDraft("speaker_intro")!;
  const legacy = vi.fn();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      Response.json({ id: extra.id, fields: [{ key: "title", value: "纸桥分享", origin: "ai" }] }),
    );
  vi.stubGlobal("fetch", fetcher);
  expect(draftsFor(source.host)).toContain(extra);
  const ui = renderToStaticMarkup(
    <CreationPanel host={source.host} apply={() => {}} placeholder="说一句" />,
  );
  expect(ui).toContain(extra.title);
  const fields = await requestDraft(
    extra,
    { id: extra.id, idea: "纸桥分享" },
    new AbortController(),
    legacy,
  );
  expect(fields[0]?.value).toBe("纸桥分享");
  expect(fetcher.mock.calls[0]?.[0]).toBe("/api/conversations/drafts/compose");
  expect(legacy).not.toHaveBeenCalled();
});

it("板块请求只含当前账号和活动编号，错误说明编号无法填入", async () => {
  vi.stubGlobal("document", {});
  const spec = findDraft("team")!;
  const id = randomUUID();
  const input = {
    id: spec.id,
    idea: "纸桥",
    event_id: randomUUID(),
    activity_id: randomUUID(),
    use_own_profile: true,
  };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ id }))
    .mockResolvedValueOnce(
      Response.json({ id: "wrong", fields: [{ key: "name", value: "纸桥队", origin: "ai" }] }),
    );
  vi.stubGlobal("fetch", fetcher);
  await expect(requestDraft(spec, input, new AbortController())).rejects.toThrow(/不完整/);
  expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
    "/api/account/me",
    "/api/conversations/drafts/compose",
  ]);
  expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({
    ...input,
    expected_user_id: id,
  });
});
