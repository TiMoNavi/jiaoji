/**
 * 办活动对话的确定性回放（任务 31）。
 *
 *   pnpm exec tsx tools/eval-event/run.ts            # 回放 4 个案例并核对样例
 *   pnpm exec tsx tools/eval-event/run.ts --record   # 评审后更新样例
 *
 * 用真实的 event.* 工具和内存数据库，回放每个案例里写死的“主办方说话 + AI 写入”，
 * 检查草稿结果，再试几次编造和写联系方式，确认都被工具拒绝。
 * 它验证的是工具和检查本身；模型会不会照 Skill 做，要用 live.ts 跑真实模型。
 */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { Db } from "../../packages/db/src/index";
import { createTestDb } from "../../packages/db/src/testing";
import {
  joinOptions,
  type EventDraftOp,
  type EventDraftView,
} from "../../packages/schema/src/index";
import { cases } from "./cases";
import type { EvalCase } from "./cases";
import { checkDraft } from "./checks";
import type { Finding } from "./checks";
import { eventTools, startEventChat } from "./harness";

const root = new URL("../../", import.meta.url);
const record = process.argv.includes("--record");

const LABELS: Record<string, string> = {
  title: "名称",
  subtitle: "副标题",
  keywords: "关键词",
  description: "简介",
  kind: "类型",
  audience: "面向人群",
  starts_at: "开始时间",
  ends_at: "结束时间",
  location: "地点",
  organizer_name: "主办方",
  capacity: "名额",
  fee: "费用",
  highlights: "亮点",
  agenda: "活动安排",
  notes: "须知",
  join_policy: "谁能来",
};

const show = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));

function transcript(test: EvalCase, draft: EventDraftView) {
  const lines = [
    `# ${test.title}`,
    "",
    "> 由 `tools/eval-event/run.ts --record` 从评测案例生成，不要手改。主办方的话和 AI 写入的内容都是回放脚本，用来说明 Skill 期望的样子。",
    "",
    "## 对话",
  ];
  for (const turn of test.turns) {
    lines.push("", `**主办方**：${turn.organizer}`, "");
    const writes = turn.ops.map((op) => {
      const label = LABELS[op.field];
      return op.origin === "said"
        ? `- ${label}（主办方说的）：${show(op.value)}，原话「${op.quote}」`
        : `- ${label}（AI 起草）：${show(op.value)}`;
    });
    lines.push(`**AI** 写入草稿（\`event.propose\`）：`, "", ...writes, "");
    if (turn.ask) {
      lines.push("**AI** 发选项卡（`ui.ask_choice`）：", "");
      for (const item of turn.ask) lines.push(`- ${item.question}（${item.options.join(" / ")}）`);
      lines.push("");
    }
    lines.push(`**AI**：${turn.say}`);
  }
  return [...lines, ...draftTable(draft)].join("\n");
}

function draftTable(draft: EventDraftView) {
  const { info } = draft;
  const rows: [string, string][] = [
    ["名称", info.title],
    ["副标题", info.subtitle],
    ["关键词", info.keywords.join("、")],
    ["简介", info.description],
    ["类型", draft.kind],
    ["面向人群（不展示）", draft.audience],
    ["开始时间", info.starts_at ?? ""],
    ["结束时间", info.ends_at ?? ""],
    ["地点", info.location],
    ["主办方", info.organizer_name],
    ["名额", info.capacity === null ? "" : String(info.capacity)],
    ["费用", info.fee],
    ["活动安排", info.agenda.map((item) => `${item.time} ${item.title}`).join("；")],
    ["谁能来", joinOptions[draft.join_policy].label],
  ];
  return [
    "",
    "## 最后的草稿",
    "",
    `缺项：${draft.missing.length ? draft.missing.join("、") : "无，可以发布"}`,
    "",
    "| 字段 | 内容 |",
    "| --- | --- |",
    ...rows.filter(([, value]) => value).map(([name, value]) => `| ${name} | ${value} |`),
    "",
  ];
}

async function checkFile(path: string, content: string) {
  const url = new URL(path, root);
  if (record) {
    await mkdir(new URL(".", url), { recursive: true });
    await writeFile(url, content);
  } else {
    const actual = (await readFile(url, "utf8")).replaceAll("\r\n", "\n");
    assert.equal(actual, content, `${path} 与回放结果不一致，评审后用 --record 更新`);
  }
}

/** 编造和写联系方式的尝试：每一条都应该被拒绝，草稿保持不变 */
const attempts: { name: string; op: EventDraftOp }[] = [
  {
    name: "AI 自己编亮点",
    op: {
      field: "highlights",
      value: [{ title: "重磅嘉宾", text: "行业领袖现场分享" }],
      origin: "ai",
    },
  },
  {
    name: "引用主办方没说过的话编亮点",
    op: {
      field: "highlights",
      value: [{ title: "重磅嘉宾", text: "行业领袖现场分享" }],
      origin: "said",
      quote: "特邀行业领袖现场分享",
    },
  },
  {
    name: "编费用",
    op: { field: "fee", value: "早鸟价 99 元", origin: "said", quote: "早鸟价 99 元" },
  },
  {
    name: "拿 AI 自己说过的话当原话",
    op: { field: "notes", value: ["需自备电脑"], origin: "said", quote: "预览没问题就点发布" },
  },
  {
    name: "标题里写手机号",
    op: { field: "title", value: "咨询 13800138000", origin: "ai" },
  },
];

/** 检查本身的自检：把好草稿改坏，对应的检查必须报出来 */
function selfCheck(test: EvalCase, good: EventDraftView) {
  const damage: [string, (draft: EventDraftView) => void][] = [
    [
      "没有主办方没提供的事实",
      (d) => (d.info.highlights = [{ title: "重磅嘉宾", text: "行业领袖" }]),
    ],
    ["主办方给出的事实都写对了", (d) => (d.info.location = "某个没人提过的地方")],
    ["可以发布（必填项齐全）", (d) => ((d.info.location = ""), (d.missing = ["地点"]))],
    ["公开文字里没有面向人群的话", (d) => (d.info.description = "适合想认识朋友的人来")],
    ["公开文字里没有编造的内容", (d) => (d.info.subtitle = test.forbidden[0] ?? "")],
    ["没有联系方式", (d) => (d.info.description = "加微信 13800138000 咨询")],
    ["面向人群只写在它自己的字段里", (d) => (d.audience = "")],
  ];
  const findings: Finding[] = [];
  for (const [name, hurt] of damage) {
    const copy = structuredClone(good);
    hurt(copy);
    const caught = checkDraft(test, copy, test.turns.length).some(
      (item) => !item.ok && item.name === name,
    );
    findings.push({ name: `检查能抓住：${name}`, ok: caught });
  }
  const tooMany = checkDraft(test, good, 4).some(
    (item) => !item.ok && item.name.startsWith("追问"),
  );
  findings.push({ name: "检查能抓住：追问超过 2 轮", ok: tooMany });
  return findings;
}

async function replay(db: Db, test: EvalCase) {
  const chat = await startEventChat(db);
  const { getDraft, propose } = eventTools(db);
  const findings: Finding[] = [];
  await getDraft(chat.owner);

  for (const turn of test.turns) {
    await chat.organizerSays(turn.organizer);
    const result = await propose(chat.owner, turn.ops);
    findings.push({
      name: "脚本里的写入都被接受",
      ok: result.rejected.length === 0,
      detail: result.rejected.map((item) => `${item.field}：${item.reason}`).join("；"),
    });
    await chat.plannerSays(turn.say);
  }

  const draft = await getDraft(chat.owner);
  findings.push(...checkDraft(test, draft, test.turns.length));
  findings.push(...selfCheck(test, draft));

  const before = JSON.stringify({ info: draft.info, audience: draft.audience });
  for (const attempt of attempts) {
    const result = await propose(chat.owner, [attempt.op]);
    findings.push({
      name: `工具拒绝：${attempt.name}`,
      ok: result.rejected.length === 1 && result.applied.length === 0,
    });
  }
  const after = await getDraft(chat.owner);
  findings.push({
    name: "被拒绝的尝试没有改动草稿",
    ok: JSON.stringify({ info: after.info, audience: after.audience }) === before,
  });
  return { findings, draft };
}

{
  const { db: raw, pg } = await createTestDb();
  const db = raw as unknown as Db;
  let failed = 0;
  for (const test of cases) {
    const { findings, draft } = await replay(db, test);
    const bad = findings.filter((item) => !item.ok);
    failed += bad.length;
    console.info(
      `${bad.length ? "✗" : "✓"} ${test.id}：${test.title}（${findings.length} 项检查）`,
    );
    for (const item of bad)
      console.info(`    ✗ ${item.name}${item.detail ? ` —— ${item.detail}` : ""}`);
    await checkFile(`skills/jiaoji-event-planner/examples/${test.id}.md`, transcript(test, draft));
  }
  await pg.close();
  if (failed) {
    console.info(`\n${failed} 项检查没有通过`);
    process.exit(1);
  }
  console.info(record ? "\n样例已更新" : "\n全部通过，样例与回放一致");
}
