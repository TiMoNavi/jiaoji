import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { normalize } from "node:path";
import {
  BUILTIN_LENSES,
  parseChecklistItem,
  ProfileData,
  parseFactData,
} from "../../packages/schema/src/index";
import type { Fact, ProfileDataInput, ProposeOp, Viewer } from "../../packages/schema/src/index";
import { filterProfile, usableFor, canCite } from "../../packages/policy/src/index";
import { DraftStore } from "../../mocks/src/mcp/draft-store";
import { mockFactId, mockBlockId } from "../../mocks/src/ids";
import { cases } from "./cases";
import type { Statement } from "./cases";

const root = new URL("../../", import.meta.url);
const eventId = "8c638195-42ca-4d1f-a0d9-bd8115b67fec";
const date = "2026-12-11";
const record = process.argv.includes("--record");
const stringify = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

async function checkFile(path: string, content: string) {
  const url = new URL(path, root);
  if (record) {
    await mkdir(new URL(".", url), { recursive: true });
    await writeFile(url, content);
  } else {
    const actual = (await readFile(url, "utf8")).replaceAll("\r\n", "\n");
    if (path.endsWith(".json")) assert.deepEqual(JSON.parse(actual), JSON.parse(content), path);
    else assert.equal(actual, content, path);
  }
}

function statementData(statement: Statement, ids: string[]) {
  return {
    ...statement.data,
    ...(statement.evidence ? { backedBy: statement.evidence.map((index) => ids[index]) } : {}),
  };
}

function view(profile: ProfileData, viewer: Viewer) {
  return filterProfile(profile, viewer, {
    ownerAgeBand: "adult",
    sharedEvent: viewer.kind === "event",
  });
}

const reports: string[] = [];
for (const sample of cases) {
  const lens = BUILTIN_LENSES[sample.lens];
  assert(!normalize(lens.question_bank).startsWith(".."));
  await readFile(new URL("skills/jiaoji-profile-builder/references/" + lens.question_bank, root));
  const folder = `benchmarks/${sample.id}`;
  const input: ProfileDataInput = {
    schemaVersion: 2,
    lens: sample.lens,
    scope: `event:${eventId}`,
    owner: { handle: `bench-${sample.id}`, displayName: sample.displayName },
    facts: [],
    layout: { template: lens.default_layout, blocks: [] },
  };
  const draft = new DraftStore({ benchmark: input });
  const ids: string[] = [];
  const modelInput: string[] = [];
  const trace: string[] = ["P0: profile.get_context", "P1: ui.request_upload"];
  let correctionApplied = !sample.correction;
  for (const [offset, entry] of sample.turns.entries()) {
    const turn = offset + 1;
    modelInput.push(entry.speech);
    if (sample.id === "private" && turn === 1) {
      const raw = sample.modelProbe ?? "";
      const preprocessed = raw
        .replace(/\b1[3-9]\d{9}\b/gu, "[PHONE]")
        .replace(/[\w.+-]+@[\w.-]+\.[a-z]+/giu, "[EMAIL]")
        .replace(/微信号\s+[\w-]+/gu, "[WECHAT]");
      modelInput.push(preprocessed);
    }
    const correction = sample.correction;
    if (correction?.turn === turn) {
      const factId = ids[correction.fact];
      assert(factId);
      const prior = draft.get("benchmark")!.profile.facts.find((fact) => fact.id === factId)!;
      const result = draft.propose(
        "benchmark",
        {
          ops: [
            {
              op: "set",
              fact: factId,
              value: statementData(correction.replacement, ids),
              text: correction.replacement.text,
              src: { kind: "user_edit" },
            },
          ],
        },
        { eventId, now: date + "T00:00:00Z" },
      );
      assert.equal(result.result.rejected.length, 0);
      const edited = draft.get("benchmark")!.profile.facts.find((fact) => fact.id === factId)!;
      correctionApplied =
        prior.text !== edited.text &&
        edited.text === correction.replacement.text &&
        edited.rev === prior.rev + 1 &&
        edited.source.kind === "user_edit" &&
        draft.get("benchmark")!.profile.facts.filter((fact) => fact.id === factId).length === 1;
    }
    for (const statement of entry.statements) {
      const operation: ProposeOp = {
        op: "add",
        origin:
          statement.source?.kind === "file" || statement.source?.kind === "link"
            ? "material"
            : "said",
        block: statement.block,
        value: statementData(statement, ids),
        text: statement.text,
        src: statement.source ?? { kind: "interview", turn },
        scope: statement.block === "seeking" ? "event" : "global",
        audience: statement.audience,
        ...(statement.audience === "owner" ? { ai_use: ["build"] } : {}),
      };
      if (statement.source?.kind === "file") trace.push("P2: material.read");
      if (statement.source?.kind === "link") {
        assert(entry.speech.includes("链接"), "链接必须由参与者提交");
        trace.push("P2: material.fetch_link");
      }
      const result = draft.propose(
        "benchmark",
        { ops: [operation] },
        { eventId, now: date + "T00:00:00Z" },
      );
      assert.equal(result.result.rejected.length, 0, stringify(result.result.rejected));
      const fid = result.result.applied[0]?.fact_id;
      assert(fid);
      ids.push(fid);
      trace.push(`${operation.scope === "event" ? "P4" : "P3"}: profile.propose`);
    }
  }
  trace.push("P6: profile.polish", "P6: 用户确认", "P7: ui.open_contact_settings", "P7: 用户发布");

  // 工具桩没有发布方法。评测在模拟的本人确认后冻结事实并生成稳定快照。
  const current = draft.get("benchmark")!.profile;
  const stable = new Map(ids.map((id, index) => [id, mockFactId("Bench", index)]));
  const facts = current.facts.map((fact): Fact => {
    const id = stable.get(fact.id)!;
    const data = { ...fact.data };
    if (Array.isArray(data.backedBy))
      data.backedBy = data.backedBy.map((ref) => stable.get(ref) ?? ref);
    const { updatedAt: _updatedAt, ...rest } = fact;
    return { ...rest, id, data, status: "confirmed" };
  });
  const blocks = current.layout.blocks
    .sort((a, b) => (lens.order?.indexOf(a.type) ?? 0) - (lens.order?.indexOf(b.type) ?? 0))
    .map((block, index) => ({
      ...block,
      id: mockBlockId("Ben", index),
      title: lens.blocks[block.type]?.title,
      factIds: block.factIds.map((ref) => stable.get(ref)!),
    }));
  const published = ProfileData.parse({ ...input, facts, layout: { ...current.layout, blocks } });
  const expectedFile = `${folder}/expected/profile.json`;
  await checkFile(expectedFile, stringify(published));
  ProfileData.parse(JSON.parse(await readFile(new URL(expectedFile, root), "utf8")));

  const publicView = view(published, { kind: "anyone" });
  const eventView = view(published, { kind: "event", eventId });
  const ownerView = view(published, { kind: "owner", eventId });
  for (const [audience, profile] of Object.entries({
    public: publicView,
    event: eventView,
    owner: ownerView,
  })) {
    await checkFile(`${folder}/expected/audiences/${audience}.json`, stringify(profile));
    assert(profile.facts.every((fact) => parseFactData(fact.block, fact.data).success));
  }
  assert(publicView.facts.every((fact) => fact.audience === "public" && fact.eventId === null));
  assert(eventView.facts.every((fact) => fact.audience !== "owner"));
  if (sample.id === "private") {
    assert(publicView.facts.length < eventView.facts.length);
    assert(eventView.facts.length < ownerView.facts.length);
  }
  const use = { matchConsent: true, eventId, ownerAgeBand: "adult" } as const;
  const viewContext = { ownerAgeBand: "adult", sharedEvent: true } as const;
  const reader = { kind: "event", eventId } as const;
  const match = facts
    .filter(
      (fact) =>
        ["offers", "seeking", "projects", "experience", "interests"].includes(fact.block) &&
        usableFor("match_rank", fact, use) &&
        canCite(reader, viewContext, fact, use),
    )
    .map((fact) => `${fact.role} | ${fact.text} | ${fact.id}`);
  await checkFile(`${folder}/expected/match-card.txt`, match.join("\n") + "\n");

  if (record) {
    await checkFile(`${folder}/persona.md`, `# ${sample.displayName}\n\n${sample.persona}\n`);
    await checkFile(
      `${folder}/materials/interview.md`,
      "# 模拟用户逐轮素材\n\n" +
        sample.turns.map((entry, offset) => `${offset + 1}. ${entry.speech}`).join("\n") +
        "\n" +
        (sample.modelProbe
          ? `\n隐私探针见评测脚本。该输入为合成数据，进入模型上下文前会被遮蔽。\n`
          : ""),
    );
    await checkFile(
      `${folder}/rubric.md`,
      "# 评分要点\n\n" +
        `- 草稿必须保留 ${sample.must.join("、")}。\n` +
        `- 草稿禁止出现 ${sample.forbidden.join("、")}。\n` +
        (sample.skipped?.length ? `- 本人主动跳过 ${sample.skipped.join("、")}。\n` : "") +
        "- 核对事实来源、私密字段与本场意图的可见范围。\n",
    );
  }
  const output = facts.map((fact) => fact.text + " " + JSON.stringify(fact.data)).join("\n");
  assert(
    sample.must.every((term) => output.includes(term)),
    sample.id + " 缺少评分要点",
  );
  assert(
    !sample.forbidden.some((term) => output.includes(term)),
    sample.id + " 发现拔高或禁用内容",
  );
  assert(
    correctionApplied &&
      facts.every((fact) => {
        switch (fact.source.kind) {
          case "interview":
            return Boolean(fact.source.turn && sample.turns[fact.source.turn - 1]);
          case "file":
            return Boolean(fact.source.materialId && fact.source.page);
          case "link":
            return fact.source.url.startsWith("https://example.com/");
          case "user_edit":
            return fact.rev > 1;
          default:
            return false;
        }
      }),
    sample.id + " 的出处或纠正不完整",
  );
  assert(
    facts
      .filter((fact) => fact.block === "offers")
      .every(
        (fact) =>
          Array.isArray(fact.data.backedBy) &&
          fact.data.backedBy.length > 0 &&
          fact.data.backedBy.every((id) =>
            facts.some((item) => item.id === id && ["projects", "experience"].includes(item.block)),
          ),
      ),
    "「能给」必须有作品或经历支撑",
  );
  const log = modelInput.join("\n") + "\n" + output;
  assert(!/19900000000|participant@example\.invalid|benchmark_private/u.test(log), "联系方式泄露");
  assert(sample.turns.length <= 15);

  const checklist = lens.checklist.map((item) => {
    const { key, min } = parseChecklistItem(item);
    const count =
      key === "contact"
        ? Number(Boolean(sample.settings))
        : key === "headline"
          ? facts.filter((fact) => fact.block === "cover").length
          : key === "now"
            ? facts.filter((fact) => fact.block === "about" && fact.data.kind === "now").length
            : key === "team"
              ? facts.filter(
                  (fact) => fact.block === "seeking" && String(fact.data.detail).includes("未组队"),
                ).length
              : facts.filter((fact) => fact.block === key).length;
    return { item, filled: count >= min, skipped: sample.skipped?.includes(item) ?? false };
  });
  assert(
    checklist.every((item) => item.filled || item.skipped),
    sample.id + " 有未覆盖且未经跳过的清单项",
  );
  const filled = checklist.filter((item) => item.filled).length;
  const skipped = checklist.filter((item) => !item.filled && item.skipped).length;
  reports.push(
    `| ${sample.id} | ${sample.turns.length} | ${filled}/${checklist.length} | ${skipped} | ${facts.length} | ${publicView.facts.length}/${eventView.facts.length}/${ownerView.facts.length} | 通过 |`,
  );
  assert(trace.at(-1) === "P7: 用户发布");
}
const report = `# 画像工具桩回归报告（${date}）\n\n| 案例 | 访谈轮数 | 清单实填 | 本人跳过 | 事实 | 公开/本场/本人 | 回归 |\n| --- | ---: | ---: | ---: | ---: | --- | --- |\n${reports.join("\n")}\n\n回归使用预录访谈和预录工具调用重放到 \`DraftStore\`。六份画像、三种受众和活动可引用匹配卡与基线一致。事实引用、隐私探针和纠正版本均通过。清单实填独立计数，跳过项不会补造。\n\n真实模型访谈完成率、模型裁判、正式联系方式过滤和渲染截图待依赖联调。\n`;
await checkFile("benchmarks/REPORT.md", report);
process.stdout.write(report);
