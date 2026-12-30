import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_TOOLS,
  BLOCK_ID_PATTERN,
  BUILTIN_LENSES,
  FACT_ID_PATTERN,
  Handle,
  ProfileData,
  ProposeInput,
  SseEvent,
  applyCanvasOps,
  blockFieldRoles,
  archivedSchemas,
  decodeSseBlock,
  encodeSse,
  exportAllJsonSchemas,
  listBlocks,
  newBlockId,
  newFactId,
  parseChecklistItem,
} from "../src/index";

describe("短 ID", () => {
  it("生成的 ID 符合格式，并且不含易混淆字符", () => {
    for (let i = 0; i < 2000; i++) {
      const f = newFactId();
      expect(f).toMatch(FACT_ID_PATTERN);
      expect(f.slice(2)).not.toMatch(/[01OIlo]/);
      expect(newBlockId()).toMatch(BLOCK_ID_PATTERN);
    }
  });
});

describe("handle（D4）", () => {
  it.each(["amber-7k2q", "abc", "a1-b2-c3"])("合法：%s", (h) =>
    expect(Handle.safeParse(h).success).toBe(true),
  );
  it.each(["ab", "Amber", "-abc", "abc-", "a--b", "admin", "e", "x".repeat(25), "中文名"])(
    "不合法：%s",
    (h) => expect(Handle.safeParse(h).success).toBe(false),
  );
});

describe("积木注册表", () => {
  it("P1 和 P2 积木都已注册", () => {
    const types = listBlocks().map((b) => b.type);
    expect(types).toEqual([
      "cover",
      "about",
      "experience",
      "projects",
      "featured",
      "offers",
      "seeking",
      "collaboration",
      "interests",
      "gallery",
      "links",
      "contact",
      "text",
      // P2
      "stats",
      "ask_me",
      "stack",
      "quote",
      "strengths",
      "traits",
      // P3（原型的模块目录）
      "education",
      "awards",
      "languages",
      "publications",
      "talks",
      "repos",
      "bookshelf",
      "places",
      "purpose",
    ]);
  });

  it("x-role 标注能从 JSON Schema 中收集到", () => {
    expect(blockFieldRoles("experience")).toContainEqual({ path: "resources", role: "offer" });
    expect(blockFieldRoles("seeking")).toContainEqual({
      path: "title",
      role: "seek",
      scope: "event",
    });
    expect(blockFieldRoles("featured")).toContainEqual({ path: "stats[].value", role: "evidence" });
    expect(blockFieldRoles("contact")).toEqual([]);
  });

  it("每个挂事实的积木都至少有一个带角色的字段", () => {
    for (const b of listBlocks()) {
      if (b.item && b.type !== "text")
        expect(blockFieldRoles(b.type).length, b.type).toBeGreaterThan(0);
    }
  });
});

describe("profileData 完整性", () => {
  const base = {
    schemaVersion: 2,
    owner: { displayName: "测试" },
    layout: {
      template: "card",
      blocks: [{ id: "b_abcdef", type: "cover", factIds: ["f_abcdefgh"] }],
    },
    facts: [
      {
        id: "f_abcdefgh",
        role: "identity",
        block: "cover",
        text: "一句话",
        data: { headline: "一句话" },
        source: { kind: "user_edit" },
      },
    ],
  };
  it("合法样例通过", () => expect(ProfileData.safeParse(base).success).toBe(true));
  it("引用不存在的事实被拒绝", () => {
    const bad = structuredClone(base);
    bad.layout.blocks[0]!.factIds = ["f_zzzzzzzz"];
    expect(ProfileData.safeParse(bad).success).toBe(false);
  });
  it("事实 data 不符合积木 schema 被拒绝", () => {
    const bad = structuredClone(base);
    (bad.facts[0]!.data as Record<string, unknown>) = { headline: "" };
    expect(ProfileData.safeParse(bad).success).toBe(false);
  });
  it("事实放进不匹配的积木被拒绝", () => {
    const bad = structuredClone(base);
    bad.layout.blocks[0]!.type = "interests";
    expect(ProfileData.safeParse(bad).success).toBe(false);
  });
  it("未知变体被拒绝", () => {
    const bad = structuredClone(base) as typeof base & {
      layout: { blocks: Array<{ variant?: string }> };
    };
    bad.layout.blocks[0]!.variant = "fancy";
    expect(ProfileData.safeParse(bad).success).toBe(false);
  });
  it("词块积木每组最多 5 个词，第 6 个被拒绝", () => {
    const words = ["用户研究", "问题拆解", "团队协作", "原型验证", "产品策略", "多出来的"];
    const make = (n: number) => {
      const data = structuredClone(base) as unknown as {
        layout: { blocks: Array<Record<string, unknown>> };
        facts: Array<Record<string, unknown>>;
      };
      const ids = words.slice(0, n).map((_, i) => `f_abcdefg${"abcdef"[i]}`.slice(0, 10));
      data.facts.push(
        ...ids.map((id, i) => ({
          id,
          role: "evidence",
          block: "strengths",
          text: words[i],
          data: { word: words[i] },
          source: { kind: "user_edit" },
        })),
      );
      data.layout.blocks.push({ id: "b_abcdeg", type: "strengths", factIds: ids });
      return data;
    };
    expect(ProfileData.safeParse(make(5)).success).toBe(true);
    const six = ProfileData.safeParse(make(6));
    expect(six.success).toBe(false);
    expect(JSON.stringify(six.error?.issues)).toContain("最多挂 5 条");
  });
  it("applyCanvasOps 改主题时不重置未给出的字段", () => {
    const p = ProfileData.parse(base);
    const next = applyCanvasOps(p, [{ op: "layout.set", theme: { accent: "#112233" } }]);
    expect(next.layout.theme).toEqual({ name: "default", accent: "#112233", cover: "grid" });
  });
});

describe("镜头", () => {
  it("4 份内置镜头都通过校验，清单项可以解析", () => {
    expect(Object.keys(BUILTIN_LENSES)).toEqual(["pro", "hackathon", "academic", "casual"]);
    for (const lens of Object.values(BUILTIN_LENSES)) {
      for (const item of lens.checklist) expect(parseChecklistItem(item).min).toBeGreaterThan(0);
    }
    expect(parseChecklistItem("projects>=2")).toEqual({ key: "projects", min: 2 });
  });
});

describe("MCP 工具", () => {
  it("工具名唯一，namespace 正确", () => {
    const names = ALL_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of ALL_TOOLS) expect(t.name.startsWith(`${t.namespace}.`)).toBe(true);
  });
  it("02 第 5 节列出的工具都已定义", () => {
    const names = ALL_TOOLS.map((t) => t.name);
    for (const n of [
      "profile.get_context",
      "profile.get_draft",
      "profile.propose",
      "profile.polish",
      "material.list",
      "material.read",
      "material.fetch_link",
      "material.describe_photo",
      "ui.request_upload",
      "ui.ask_choice",
      "ui.open_assessment",
      "ui.open_contact_settings",
      "ui.focus_block",
    ]) {
      expect(names).toContain(n);
    }
  });
  it("propose 的输入按 schema 校验", () => {
    expect(
      ProposeInput.safeParse({
        ops: [
          {
            op: "add",
            block: "offers",
            text: "x",
            value: { title: "x" },
            origin: "said",
            quote: "我能帮人做 x",
            src: { kind: "interview", turn: 1 },
          },
          { op: "pick", card: "c1", choices: ["像素画"] },
        ],
      }).success,
    ).toBe(true);
    expect(
      ProposeInput.safeParse({ ops: [{ op: "add", block: "offers", value: {} }] }).success,
    ).toBe(false);
    // origin 必填：模型必须说明这条是本人说的、材料里的还是推断的
    expect(
      ProposeInput.safeParse({
        ops: [{ op: "add", block: "offers", text: "x", value: { title: "x" } }],
      }).success,
    ).toBe(false);
  });
});

describe("SSE", () => {
  it("编码后能解码回同一个事件", () => {
    const e = {
      id: 7,
      type: "message.delta" as const,
      data: { message_id: crypto.randomUUID(), delta: "你好\n世界" },
    };
    const d = decodeSseBlock(encodeSse(e).trimEnd())!;
    expect(SseEvent.parse({ id: d.id, type: d.type, data: d.data })).toMatchObject(e);
  });
});

describe("JSON Schema 导出", () => {
  const { files } = exportAllJsonSchemas();
  it("包含核心契约、全部积木和全部工具", () => {
    expect(files["profile-data.schema.json"]).toBeTruthy();
    expect(Object.keys(files).filter((k) => k.startsWith("blocks/")).length).toBe(
      listBlocks().length,
    );
    expect(Object.keys(files).filter((k) => k.startsWith("mcp/")).length).toBe(ALL_TOOLS.length);
  });

  it("generated/ 与源码一致（不一致时运行 pnpm schema:export）", () => {
    const dir = join(import.meta.dirname, "..", "generated");
    const onDisk = new Map<string, string>();
    const walk = (d: string, prefix: string) => {
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) walk(p, `${prefix}${name}/`);
        else onDisk.set(`${prefix}${name}`, readFileSync(p, "utf8"));
      }
    };
    walk(dir, "");
    const archive = archivedSchemas({ files });
    expect([...onDisk.keys()].sort()).toEqual(Object.keys(archive).sort());
    for (const [name, content] of Object.entries(archive)) {
      expect(onDisk.get(name), name).toBe(JSON.stringify(content, null, 2) + "\n");
    }
  });
});
