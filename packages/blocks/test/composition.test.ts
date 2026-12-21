import { describe, expect, it } from "vitest";
import { ProfileData } from "@jiaoji/schema";
import { MEDIA_SAMPLES, checkComposition, similar } from "../src";

const L = "abcdefghjkmnpqrstuvwxyz";
let n = 0;
const fid = () => `f_${L[Math.floor(n / 23) % 23]}${L[n % 23]}aaaaaa`.slice(0, 10) + (n++, "");
const bid = () => `b_${L[n % 23]}${L[Math.floor(n++ / 23) % 23]}cdef`.slice(0, 8);

interface FactSeed {
  block: string;
  role?: string;
  text: string;
  data: Record<string, unknown>;
  status?: "draft" | "confirmed";
  source?: string;
}
interface BlockSeed {
  type: string;
  facts: FactSeed[];
}

function build(blocks: BlockSeed[], opts: { cover?: boolean } = {}) {
  n = 0;
  const all: BlockSeed[] =
    opts.cover === false
      ? blocks
      : [
          {
            type: "cover",
            facts: [{ block: "cover", role: "identity", text: "封面", data: { headline: "封面" } }],
          },
          ...blocks,
        ];
  const facts: unknown[] = [];
  const nodes = all.map((b) => {
    const ids = b.facts.map((f) => {
      const id = fid();
      facts.push({
        id,
        role: f.role ?? "evidence",
        block: f.block,
        text: f.text,
        data: f.data,
        status: f.status ?? "confirmed",
        source: { kind: f.source ?? "interview" },
      });
      return id;
    });
    return { id: bid(), type: b.type, factIds: ids };
  });
  return ProfileData.parse({
    schemaVersion: 2,
    owner: { displayName: "测试" },
    layout: { template: "manual", blocks: nodes },
    facts,
  });
}

const word = (block: string, w: string): FactSeed => ({ block, text: w, data: { word: w } });
const rules = (blocks: BlockSeed[], opts?: { cover?: boolean }) =>
  checkComposition(build(blocks, opts)).map((i) => i.rule);

describe("页面选用规则", () => {
  it("干净的页面没有违规", () => {
    expect(
      rules([
        {
          type: "strengths",
          facts: ["用户研究", "问题拆解", "原型验证"].map((w) => word("strengths", w)),
        },
      ]),
    ).toEqual([]);
  });

  it("所有示例页面都没有 error 级违规", () => {
    for (const [key, sample] of Object.entries(MEDIA_SAMPLES)) {
      const errors = checkComposition(ProfileData.parse(sample.data)).filter(
        (i) => i.severity === "error",
      );
      expect(errors, key).toEqual([]);
    }
  });

  it("没有封面是 error", () => {
    expect(
      rules(
        [
          {
            type: "strengths",
            facts: ["甲甲甲", "乙乙乙", "丙丙丙"].map((w) => word("strengths", w)),
          },
        ],
        { cover: false },
      ),
    ).toContain("cover-required");
  });

  it("同一个语义槽位（strengths）出现两份是 error，可重复的积木（text）不受限", () => {
    const three = ["甲甲甲", "乙乙乙", "丙丙丙"].map((w) => word("strengths", w));
    const other = ["丁丁丁", "戊戊戊", "己己己"].map((w) => word("strengths", w));
    expect(
      rules([
        { type: "strengths", facts: three },
        { type: "strengths", facts: other },
      ]),
    ).toContain("slot-once");
    const text = (t: string): BlockSeed => ({
      type: "text",
      facts: [{ block: "text", role: "none", text: t, data: { markdown: t } }],
    });
    expect(rules([text("第一段内容"), text("另一段完全不同的内容")])).not.toContain("slot-once");
  });

  it("能力词和特点词里的同一个词算重复，并建议保留已确认、来源更明确的那条", () => {
    const profile = build([
      {
        type: "strengths",
        facts: [
          { ...word("strengths", "团队协作"), source: "user_edit", status: "draft" },
          word("strengths", "用户研究"),
          word("strengths", "原型验证"),
        ],
      },
      {
        type: "traits",
        facts: [word("traits", "团队协作"), word("traits", "好奇心强"), word("traits", "喜欢动手")],
      },
    ]);
    const dup = checkComposition(profile).filter((i) => i.rule === "dup-text");
    expect(dup).toHaveLength(1);
    // 本人视图里两条都在：草稿的那条排名低，建议保留 traits 里已确认、出自访谈的那条；代码只提建议，不删
    const confirmed = profile.facts.find((f) => f.block === "traits" && f.text === "团队协作")!;
    expect(dup[0]!.keep).toBe(confirmed.id);
    expect(dup[0]!.factIds).toHaveLength(2);
  });

  it("长文本：说同一件事（包含或高度相似）报 dup-text，不同的事不报", () => {
    expect(
      similar(
        "把检测模型压缩到 512KB 的单片机上运行",
        "把检测模型压缩到 512KB 的单片机上运行，并做了量化",
      ),
    ).toBe(true);
    expect(similar("做过一次校园活动策划", "搭建协作工作台的第一版")).toBe(false);
    expect(similar("短词", "短词")).toBe(true);
    expect(similar("产品", "产品经理")).toBe(false); // 太短的包含不算
  });

  it("同一张图、同一个链接用在两条事实里各报一次，不同的不报", () => {
    const img = { src: "/a.jpg", alt: "a" };
    const proj = (title: string, image: unknown, url: string): FactSeed => ({
      block: "projects",
      text: title,
      data: { title, image, href: url },
    });
    const issues = rules([
      {
        type: "projects",
        facts: [
          proj("甲项目", img, "https://example.com/a"),
          proj("乙项目", img, "https://www.example.com/a/?utm=1"),
        ],
      },
    ]);
    expect(issues).toContain("dup-media");
    expect(issues).toContain("dup-link");
    expect(
      rules([
        {
          type: "projects",
          facts: [
            proj("甲项目", { src: "/a.jpg", alt: "" }, "https://example.com/a"),
            proj("乙项目", { src: "/b.jpg", alt: "" }, "https://example.com/b"),
          ],
        },
      ]),
    ).toEqual([]);
  });

  it("数字没有口径是 error", () => {
    const stat = (basis?: string): FactSeed => ({
      block: "stats",
      text: "40k+",
      data: { value: "40k+", label: "下载量", ...(basis ? { basis } : {}) },
    });
    expect(rules([{ type: "stats", facts: [stat()] }])).toContain("stat-basis");
    expect(rules([{ type: "stats", facts: [stat("2024 年全年，iOS 商店")] }])).not.toContain(
      "stat-basis",
    );
  });

  it("词块不足 3 个词提示退成标签行", () => {
    expect(
      rules([{ type: "traits", facts: [word("traits", "愿意倾听"), word("traits", "好奇心强")] }]),
    ).toContain("cloud-size");
  });

  it("栏目太多提示收一收", () => {
    const blocks: BlockSeed[] = Array.from({ length: 15 }, (_, i) => ({
      type: "text",
      facts: [
        {
          block: "text",
          role: "none",
          text: `第${"一二三四五六七八九十甲乙丙丁戊"[i]}段完全不同的内容 ${i * 7919}`,
          data: { markdown: `内容 ${i}` },
        },
      ],
    }));
    expect(rules(blocks)).toContain("page-length");
  });

  it("规则可配置：关掉、改严重程度、改阈值，不用改检查代码", () => {
    const profile = build([
      { type: "strengths", facts: [word("strengths", "团队协作"), word("strengths", "用户研究")] },
    ]);
    const base = checkComposition(profile);
    expect(base.map((i) => i.rule)).toEqual(["cloud-size"]);
    // 关掉
    expect(
      checkComposition(profile, undefined, { rules: { "cloud-size": { enabled: false } } }),
    ).toEqual([]);
    // 升级成 error
    expect(
      checkComposition(profile, undefined, { rules: { "cloud-size": { severity: "error" } } })[0]!
        .severity,
    ).toBe("error");
    // 改阈值：2 个词也够
    expect(checkComposition(profile, undefined, { cloudMin: 2 })).toEqual([]);
    // 栏目数上限
    const many = build(
      ["offers", "links", "gallery", "interests", "stack"].map((type) => ({
        type,
        facts: [],
      })),
    );
    expect(
      checkComposition(many, undefined, { maxSections: 1 }).some((i) => i.rule === "page-length"),
    ).toBe(false); // 空积木整块隐藏，不算栏目
  });

  it("可重复的积木类型也可配置", () => {
    const two = build([
      {
        type: "offers",
        facts: [{ block: "offers", text: "做增长", data: { title: "做增长", backedBy: [] } }],
      },
      {
        type: "offers",
        facts: [{ block: "offers", text: "做内容", data: { title: "做内容", backedBy: [] } }],
      },
    ]);
    expect(checkComposition(two).some((i) => i.rule === "slot-once")).toBe(true);
    expect(
      checkComposition(two, undefined, { repeatable: ["offers"] }).some(
        (i) => i.rule === "slot-once",
      ),
    ).toBe(false);
  });
});
