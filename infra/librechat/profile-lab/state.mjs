// 画像实验台的共享状态：MCP 工具（mcp.mjs）写，预览页（preview.mjs）读。
// 只用于本地试跑 skill 和工具设计；正式实现见 packages/schema 与任务 21。
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomInt } from "node:crypto";

export const STATE_PATH =
  process.env.LAB_STATE || new URL("./.local/state.json", import.meta.url).pathname;
export const EVENTS = JSON.parse(readFileSync(new URL("./events.json", import.meta.url), "utf8"));

export const STAGES = [
  { id: "opening", label: "认识你" },
  { id: "experience", label: "经历与价值" },
  { id: "purpose", label: "这次来" },
  { id: "extras", label: "兴趣与链接" },
  { id: "review", label: "看初稿" },
  { id: "publish", label: "发布" },
];

/** 写进哪种积木，说明访谈走到了哪一段。阶段由服务端按写入推进，模型只在看初稿和往回走时切换。 */
const STAGE_OF_BLOCK = {
  cover: "opening",
  about: "opening",
  experience: "experience",
  projects: "experience",
  featured: "experience",
  offers: "experience",
  collaboration: "experience",
  purpose: "purpose",
  interests: "extras",
  links: "extras",
  gallery: "extras",
  text: "extras",
};
export function advanceStage(state, block) {
  const order = STAGES.map((s) => s.id);
  const target = STAGE_OF_BLOCK[block];
  const from = state.stage;
  // 只往前推，不自动进入看初稿；已经在看初稿时补写内容也不往回跳
  if (
    !target ||
    order.indexOf(target) <= order.indexOf(from) ||
    order.indexOf(from) >= order.indexOf("review")
  )
    return null;
  state.stage = target;
  return { from, to: target };
}

/** 与 packages/schema/src/blocks/p1.ts 对齐的简化字段表 */
const CONTRIBUTION = ["individual", "lead", "core", "member", "contributor"];
const STAGE_VALUES = ["idea", "prototype", "beta", "launched", "archived"];
export const BLOCKS = {
  cover: { label: "封面", fields: { headline: [1, 160], motto: [0, 120], intro: [0, 400] } },
  about: { label: "关于我" },
  experience: {
    label: "经历",
    fields: {
      title: [1, 80],
      period: [0, 40],
      start: ["ym"],
      end: ["ym"],
      location: [0, 40],
      contribution: ["enum", CONTRIBUTION],
      details: ["list", 8, 300],
      resources: [0, 300],
    },
  },
  projects: {
    label: "作品与案例",
    fields: {
      title: [1, 80],
      note: [0, 120],
      description: [0, 500],
      href: ["url"],
      contribution: ["enum", CONTRIBUTION],
      stage: ["enum", STAGE_VALUES],
      stack: ["list", 12, 40],
    },
  },
  offers: {
    label: "能给",
    fields: { title: [1, 80], description: [0, 300], backedBy: ["refs", 5] },
  },
  // 这次来：写本人自己——为什么来、关心什么、想弄明白或体验什么。按活动区分。
  // 不写“想找什么样的人”：那会随时段变化，放在找人模块里随时说、随时改。
  purpose: {
    label: "这次来",
    fields: { statement: [1, 120], topics: ["list", 3, 40] },
  },
  collaboration: {
    label: "合作方式",
    fields: { title: [1, 40], note: [0, 60], description: [0, 300] },
  },
  interests: {
    label: "兴趣",
    fields: { title: [1, 40], note: [0, 60], description: [0, 300], links: ["links", 5] },
  },
  links: {
    label: "外链",
    fields: { title: [1, 60], href: ["url", true], platform: [0, 30], description: [0, 160] },
  },
  text: { label: "文本", fields: { markdown: [1, 2000] } },
};
const ABOUT_KINDS = {
  now: { title: [0, 40], position: [1, 120], paragraphs: ["list", 4, 300] },
  info: { label: [1, 20], value: [1, 120] },
  tags: { tags: ["list", 12, 30, true] },
  motto: { motto: [1, 120] },
};

const CONTACT_PATTERNS = [
  /[\w.%+-]+@[\w.-]+\.[a-z]{2,}/iu,
  /(?:\+?86[ -]?)?1[3-9]\d(?:[ -]?\d){8}\b/u,
  /(?:微信(?:号)?|wechat|weixin|vx|v信)[：:\s]+[\w-]{3,}/iu,
];

/** 各镜头的清单：[key, 标签, 至少几条, 是否必需] */
export const CHECKLISTS = {
  hackathon: [
    ["headline", "一句话定位", 1, true],
    ["now", "现在在做", 1, true],
    ["evidence", "经历或作品", 1, true],
    ["offers", "能给（本人确认）", 1, true],
    ["purpose", "这次来", 1, true],
    ["interests", "兴趣", 1, false],
    ["contact", "联系方式", 1, false],
  ],
  academic: [
    ["headline", "一句话定位", 1, true],
    ["now", "在研究什么", 1, true],
    ["evidence", "论文或项目", 1, true],
    ["offers", "能给（本人确认）", 1, true],
    ["purpose", "这次来", 1, true],
    ["interests", "兴趣", 1, false],
    ["contact", "联系方式", 1, false],
  ],
  casual: [
    ["headline", "一句话介绍", 1, true],
    ["purpose", "这次来", 1, true],
    ["interests", "兴趣", 3, true],
    ["now", "现在在做", 1, false],
    ["contact", "联系方式", 1, false],
  ],
  pro: [
    ["headline", "一句话定位", 1, true],
    ["now", "现在在做", 1, true],
    ["evidence", "经历或作品", 2, true],
    ["offers", "能给（本人确认）", 2, true],
    ["purpose", "这次来", 1, true],
    ["interests", "兴趣", 1, false],
    ["contact", "联系方式", 1, false],
  ],
};

export function eventById(id) {
  return EVENTS.find((e) => e.id === id) ?? EVENTS[0];
}

export function freshState(eventId = EVENTS[0].id) {
  const now = new Date().toISOString();
  return {
    version: 1,
    eventId: eventById(eventId).id,
    startedAt: now,
    updatedAt: now,
    stage: "opening",
    facts: [],
    cards: [],
    log: [],
    contactOpened: false,
    seq: 0,
  };
}

export function load() {
  try {
    return JSON.parse(readFileSync(STATE_PATH, "utf8"));
  } catch {
    return freshState();
  }
}

export function save(state) {
  state.updatedAt = new Date().toISOString();
  mkdirSync(dirname(STATE_PATH), { recursive: true });
  const tmp = `${STATE_PATH}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 1));
  renameSync(tmp, STATE_PATH);
}

// 与 packages/schema 的 FactId / BlockId 一致：去掉易混淆的 0 O 1 I l o
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
export function newId(prefix) {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}_${s}`;
}

function checkText(path, v, [min, max], errors) {
  if (typeof v !== "string") return errors.push(`${path} 应为字符串`);
  if (v.trim().length < min) errors.push(`${path} 不能为空`);
  if (v.length > max) errors.push(`${path} 超过 ${max} 字（现在 ${v.length} 字）`);
}

function checkFields(prefix, value, spec, errors) {
  for (const key of Object.keys(value)) {
    if (!(key in spec))
      errors.push(`${prefix}${key} 不是这个积木的字段，可用字段：${Object.keys(spec).join("、")}`);
  }
  for (const [key, rule] of Object.entries(spec)) {
    const v = value[key];
    const required =
      (typeof rule[0] === "number" && rule[0] > 0) || rule[1] === true || rule[3] === true;
    if (v === undefined || v === null || v === "") {
      if (required) errors.push(`缺少必填字段 ${prefix}${key}`);
      continue;
    }
    const p = `${prefix}${key}`;
    if (typeof rule[0] === "number") checkText(p, v, rule, errors);
    else if (rule[0] === "ym" && !/^\d{4}(-\d{2})?$/u.test(String(v)))
      errors.push(`${p} 写成 YYYY 或 YYYY-MM（例如 2025-09）；口语的时间写在 period 里`);
    else if (rule[0] === "enum" && !rule[1].includes(v))
      errors.push(`${p} 只能是 ${rule[1].join(" / ")}`);
    else if (rule[0] === "url" && !/^https?:\/\/\S+$/u.test(String(v)))
      errors.push(`${p} 应为 http(s) 链接`);
    else if (rule[0] === "list") {
      if (!Array.isArray(v)) errors.push(`${p} 应为数组`);
      else {
        if (v.length > rule[1]) errors.push(`${p} 最多 ${rule[1]} 条`);
        v.forEach((x, i) => checkText(`${p}[${i}]`, x, [1, rule[2]], errors));
      }
    } else if (rule[0] === "refs") {
      if (!Array.isArray(v) || v.length > rule[1])
        errors.push(`${p} 应为最多 ${rule[1]} 个事实 ID 的数组`);
    } else if (rule[0] === "links") {
      if (!Array.isArray(v) || v.length > rule[1])
        errors.push(`${p} 应为最多 ${rule[1]} 个 {title, href} 的数组`);
      else
        v.forEach((l, i) => {
          if (!l || typeof l.title !== "string" || !/^https?:\/\//u.test(l.href ?? ""))
            errors.push(`${p}[${i}] 应为 {title, href}`);
        });
    }
  }
}

export function validateValue(block, value) {
  const errors = [];
  const def = BLOCKS[block];
  if (!def) return [`没有积木 ${block}，可用：${Object.keys(BLOCKS).join("、")}`];
  if (!value || typeof value !== "object" || Array.isArray(value)) return ["value 应为对象"];
  if (block === "about") {
    const spec = ABOUT_KINDS[value.kind];
    if (!spec) return [`about.kind 只能是 ${Object.keys(ABOUT_KINDS).join(" / ")}`];
    const { kind: _kind, ...rest } = value;
    checkFields("", rest, spec, errors);
  } else {
    checkFields("", value, def.fields, errors);
  }
  if (CONTACT_PATTERNS.some((re) => re.test(JSON.stringify(value)))) {
    errors.push(
      "内容里像是有微信、手机号或邮箱。联系方式请让本人在联系方式面板里填（ui_open_contact_settings），不要写进页面",
    );
  }
  return errors;
}

export function checklist(state) {
  const lens = eventById(state.eventId).lens;
  const ok = state.facts.filter((f) => f.confirmed);
  const count = {
    headline: ok.filter((f) => f.block === "cover" && f.value.headline).length,
    now: ok.filter((f) => f.block === "about" && f.value.kind === "now").length,
    evidence: ok.filter((f) => ["experience", "projects"].includes(f.block)).length,
    offers:
      ok.filter((f) => f.block === "offers").length +
      ok.filter((f) => f.block === "experience" && f.value.resources).length,
    purpose: ok.filter((f) => f.block === "purpose").length,
    interests: ok.filter((f) => f.block === "interests").length,
    contact: state.contactOpened ? 1 : 0,
  };
  return CHECKLISTS[lens].map(([key, label, min, required]) => ({
    key,
    label,
    min,
    required,
    count: count[key],
    done: count[key] >= min,
  }));
}

export function compactFact(f) {
  return {
    id: f.id,
    block: f.block,
    text: f.text,
    origin: f.origin,
    ...(f.confirmed ? {} : { needs_confirm: true }),
  };
}
