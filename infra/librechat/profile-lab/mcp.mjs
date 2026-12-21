// 画像实验台的 MCP 工具（stdio）。由实验用 LibreChat 启动，状态写进 state.json，预览页实时展示。
// 工具名用下划线（OpenAI 兼容接口不接受点号）；对应的正式契约草案见 tasks/22-profile-skill/ui-tools-draft.md。
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import {
  BLOCKS,
  STAGES,
  advanceStage,
  checklist,
  compactFact,
  eventById,
  load,
  newId,
  save,
  validateValue,
} from "./state.mjs";
import { latestUserMessageAt, quoteIsVerbatim } from "./quotes.mjs";
import { materialList, materialRead } from "./materials.mjs";

const FIELD_GUIDE = `各积木的 value 字段（* 为必填）：
- cover：headline*（一句话定位 ≤160）、motto、intro（开场段落 ≤400）
- about：四选一 {kind:"now", position*（现在在做什么 ≤120）, title, paragraphs:[…]}；{kind:"info", label*, value*}；{kind:"tags", tags*:[…]}；{kind:"motto", motto*}
- experience：title*（职位或角色）、period、start、end（YYYY 或 YYYY-MM）、location、details:[…]、resources（这段经历让本人能提供的资源或帮助 ≤300）、contribution
- projects：title*、note（≤120）、description（≤500）、href、stack:[…]、contribution、stage
- offers（能给，别人可以来找本人帮的忙）：title*（≤80）、description、backedBy:[支撑它的经历或作品的 id 或本次调用里的 ref]
- purpose（这次来）：statement*（≤120，用本人的口吻写他为什么来、关心什么、想弄明白或体验什么）、topics:[想聊的话题，≤3 个，每个 ≤40]
- collaboration：title*（≤40）、note（≤60）、description
- interests：title*（≤40）、note（≤60）、description、links:[{title, href}]
- links：title*、href*、platform、description
- text：markdown*
contribution 只能是 individual / lead / core / member / contributor；stage 只能是 idea / prototype / beta / launched / archived。这两项以及 period、start、end，只有资料写了或本人说了才填。`;

const tools = [
  {
    name: "material_list",
    description:
      "列出对方上传过的材料（文件名、file_id、类型、大小）。对方说传了简历或作品时先调用这个，再用 material_read 读取。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "material_read",
    description:
      "读取一份上传材料的正文（PDF、Word、PPT、Excel、Markdown、文本）。联系方式已替换成占位符，读到的内容照常用来写草稿，但占位符不写进页面。读不出来时会告诉你原因，这时请对方把内容粘贴到对话里。",
    inputSchema: {
      type: "object",
      properties: { file_id: { type: "string", description: "material_list 返回的 file_id" } },
      required: ["file_id"],
      additionalProperties: false,
    },
  },
  {
    name: "profile_get_context",
    description:
      "读取这场活动的信息（类型、来的人、主办方的期望、时段）、当前阶段、清单进度和草稿摘要。开场先调用一次；之后想看草稿全貌时也可以调用。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "profile_propose",
    description: `把信息写进草稿，或修改、删除、确认已有内容。可以一次提交多条操作。
op 取值：
- pick：对方在 ui_ask 卡片上点了带 writes 的选项，用它把这些选项原样写进页面。card 写卡片 id，choices 写他点的选项 label。写进去的就是卡片上他看到的那句，不用你再转述；他选了“其他”或者边选边改，就用 add 按他的话写。
- add：新增一条。需要 block、value、text（一句话说清这条内容，不用第一人称）、origin。
  origin：said = 本人在对话里说的；material = 资料里写着的；inferred = 你推断或替他概括出来的（例如“别人可以来找他帮什么”）。inferred 的内容在本人确认前不会出现在页面上，请用 ui_confirm_facts 请他确认。
  quote：本人原话或资料原文（≤200 字），said 和 material 的内容都要带上。服务端会对照对话记录核对，原话里找不到的，按 inferred 处理。
  ref：给这条起个临时名字（例如 t_1），同一次调用里后面的 offers.backedBy 可以引用它。
- set：修改已有的一条。fact 写它的 id；value 里只放要改的字段，会合并进原内容；本人口头纠正时 origin 写 said。改动本人点选或确认过的内容后，这条会回到待确认。
- remove：删除一条，fact 写 id。
- confirm：本人在确认卡上说对了以后调用，fact 写 id。没上过确认卡的条目不能确认。
${FIELD_GUIDE}`,
    inputSchema: {
      type: "object",
      properties: {
        ops: {
          type: "array",
          minItems: 1,
          maxItems: 12,
          items: {
            type: "object",
            properties: {
              op: { type: "string", enum: ["add", "set", "remove", "confirm", "pick"] },
              card: { type: "string" },
              choices: { type: "array", items: { type: "string" } },
              block: { type: "string", enum: Object.keys(BLOCKS) },
              value: { type: "object" },
              text: { type: "string" },
              origin: { type: "string", enum: ["said", "material", "inferred"] },
              quote: { type: "string" },
              ref: { type: "string" },
              scope: { type: "string", enum: ["global", "event"] },
              fact: { type: "string" },
              reason: { type: "string" },
            },
            required: ["op"],
          },
        },
      },
      required: ["ops"],
      additionalProperties: false,
    },
  },
  {
    name: "ui_ask",
    description:
      "在对话里插入一张选项卡，让对方点选而不是打字。一张卡放 1–3 个问题，每个问题 2–4 个选项，把你认为最可能的放第一个并标 recommended。对方总可以选“其他”自己写。选项可以带 preview（某条草稿 id，或一段要展示的文字），用于让对方比较不同写法。如果选项本身就是要写进页面的内容（例如“别人可以来找他帮什么”、一句话定位），把要写的那条放进 writes，对方点了之后用 profile_propose 的 pick 原样写入。带 writes 的选项，界面直接按页面上的样子显示那句话，label 只用来回传他的选择；description 只是给对方看的解释，不会写进页面。对方的选择会作为下一条消息发回来。实验台的对话界面不渲染卡片，所以在你的正文里，要把选项用编号列出来（1. 2. 3. ……），让对方直接回数字。",
    inputSchema: {
      type: "object",
      properties: {
        questions: {
          type: "array",
          minItems: 1,
          maxItems: 3,
          items: {
            type: "object",
            properties: {
              question: { type: "string", description: "完整的问题，单独看也能看懂" },
              header: { type: "string", description: "≤8 字的小标题，例如“能帮什么”" },
              multi: { type: "boolean", description: "是否可以多选" },
              options: {
                type: "array",
                minItems: 2,
                maxItems: 4,
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string", description: "≤40 字" },
                    description: { type: "string", description: "≤120 字，可选" },
                    recommended: { type: "boolean" },
                    preview: {
                      type: "object",
                      properties: { fact: { type: "string" }, text: { type: "string" } },
                    },
                    writes: {
                      type: "object",
                      description:
                        "点了这个选项就写进页面的一条：{block, value, text}，字段同 profile_propose 的 add；offers 可在 value.backedBy 里写经历 id",
                      properties: {
                        block: { type: "string", enum: Object.keys(BLOCKS) },
                        value: { type: "object" },
                        text: { type: "string" },
                      },
                      required: ["block", "value", "text"],
                    },
                  },
                  required: ["label"],
                },
              },
            },
            required: ["question", "options"],
          },
        },
      },
      required: ["questions"],
      additionalProperties: false,
    },
  },
  {
    name: "ui_confirm_facts",
    description:
      "插入一张“对 / 改一下 / 不要”的确认卡，列出几条草稿，每条并排显示本人原话和页面上的写法。用于请本人确认你推断的内容（origin 为 inferred），也可以在看初稿时请他核对容易写偏的几条。对方的选择会作为下一条消息发回来；他说对，再用 profile_propose 的 confirm 标成已确认。实验台的对话界面不渲染卡片，所以在正文里把每条编号列出来，请他回“对 / 改 1 / 不要 2”这样的话。",
    inputSchema: {
      type: "object",
      properties: {
        facts: { type: "array", minItems: 1, maxItems: 6, items: { type: "string" } },
        prompt: { type: "string", description: "卡片上的一句说明，≤120 字，可选" },
      },
      required: ["facts"],
      additionalProperties: false,
    },
  },
  {
    name: "ui_show_preview",
    description:
      "在对话里插入一张小预览，展示几条草稿放到页面上是什么样子，例如刚整理好的一段经历。可以指定组件样式 variant。",
    inputSchema: {
      type: "object",
      properties: {
        facts: { type: "array", minItems: 1, maxItems: 8, items: { type: "string" } },
        variant: { type: "string", description: "组件样式，例如 cards、timeline、list，可选" },
        caption: { type: "string", description: "≤60 字，可选" },
      },
      required: ["facts"],
      additionalProperties: false,
    },
  },
  {
    name: "ui_set_stage",
    description: `切换页面顶部显示的阶段：${STAGES.filter((s) => s.id !== "publish")
      .map((s) => `${s.id}（${s.label}）`)
      .join(
        "、",
      )}。可以来回切换。进入 review 时会检查清单，缺必需项会被拒绝并告诉你缺什么；对方明确说要先看稿时带上 user_asked:true。发布只能由本人在界面上点，不能切到 publish。`,
    inputSchema: {
      type: "object",
      properties: {
        stage: { type: "string", enum: STAGES.map((s) => s.id) },
        user_asked: { type: "boolean" },
      },
      required: ["stage"],
      additionalProperties: false,
    },
  },
  {
    name: "ui_request_upload",
    description: "插入上传卡片，请对方发简历、作品链接或照片。",
    inputSchema: {
      type: "object",
      properties: {
        kinds: {
          type: "array",
          minItems: 1,
          maxItems: 3,
          items: { type: "string", enum: ["file", "link", "photo"] },
        },
        hint: { type: "string", description: "≤120 字，可选" },
      },
      required: ["kinds"],
      additionalProperties: false,
    },
  },
  {
    name: "ui_open_contact_settings",
    description: "打开联系方式面板。微信、手机号、邮箱不在对话里收，请对方在面板里自己填。",
    inputSchema: {
      type: "object",
      properties: { reason: { type: "string", description: "≤120 字，可选" } },
      additionalProperties: false,
    },
  },
];

const ok = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const fail = (message) => ({ content: [{ type: "text", text: message }], isError: true });

function addCard(state, type, body) {
  const card = { id: newId("c"), type, at: new Date().toISOString(), stage: state.stage, ...body };
  state.cards.push(card);
  return card;
}

function context(state) {
  const event = eventById(state.eventId);
  return {
    event: {
      name: event.name,
      type: event.lens,
      summary: event.summary,
      audience: event.audience,
      organizer_note: event.organizer_note,
      phases: event.phases,
      style: event.style,
    },
    stage: state.stage,
    stages: STAGES.map((s) => `${s.id}（${s.label}）`),
    checklist: checklist(state),
    draft: state.facts.map(compactFact),
    external: { assessment: null },
    materials: [],
  };
}

const EVIDENCE_BLOCKS = ["experience", "projects", "featured"];

/** “能给”是在替本人对别人做承诺（x-role: offer），只有本人点选或确认过才生效。
 *  看的是这一次写入有没有碰到 offer 角色的内容：offers 积木，或经历里的 resources。 */
const touchesOffer = (block, before, after) =>
  block === "offers"
    ? JSON.stringify(before) !== JSON.stringify(after)
    : Boolean(after?.resources) && after.resources !== before?.resources;

/** 写入后的确认状态：本人原话核对得上、或本人在卡片上点选的，直接生效；其余等本人确认。 */
async function settle(fact, origin, quote, offerTouched) {
  if (origin !== "picked" && offerTouched) {
    fact.origin = origin;
    fact.confirmed = false;
    return "“能给”的内容要本人点选或确认后才上页面：用 ui_confirm_facts 请他看一眼，或者下次放进 ui_ask 的 writes";
  }
  if (origin === "said" && quote && !(await quoteIsVerbatim(quote))) {
    fact.origin = "inferred";
    fact.confirmed = false;
    return "quote 在对方的消息里找不到原文，已按 inferred 处理，需要他确认";
  }
  fact.origin = origin;
  fact.confirmed = origin !== "inferred";
  return null;
}

function addFact(state, { block, value, text, origin, quote, scope }) {
  const errors = validateValue(block, value);
  if (errors.length) throw new Error(errors.join("；"));
  const fact = {
    id: newId("f"),
    block,
    value,
    text: text.trim().slice(0, 500),
    origin,
    quote: quote?.slice(0, 200),
    confirmed: origin !== "inferred",
    scope: block === "purpose" ? "event" : (scope ?? "global"),
    createdAt: new Date().toISOString(),
  };
  state.facts.push(fact);
  // 资料一次性导入会写进很多种积木，不代表对话走到了那里；只有对话里写进的内容推进阶段
  const moved = origin === "material" ? null : advanceStage(state, block);
  if (moved) addCard(state, "stage", { ...moved, auto: true });
  return fact;
}

async function propose(state, ops) {
  const refs = new Map();
  const results = [];
  const byId = (id) => state.facts.find((f) => f.id === (refs.get(id) ?? id));
  const pendingBackedBy = [];
  const report = (fact, extra = {}) => ({
    ok: true,
    id: fact.id,
    ...(fact.confirmed ? {} : { needs_confirm: true }),
    ...extra,
  });

  for (const op of ops) {
    try {
      if (op.op === "add") {
        if (!op.text?.trim()) throw new Error("add 需要 text");
        if (!op.origin) throw new Error("add 需要 origin（said / material / inferred）");
        const fact = addFact(state, { ...op, value: { ...(op.value ?? {}) } });
        const note = await settle(
          fact,
          op.origin,
          op.quote,
          touchesOffer(fact.block, undefined, fact.value),
        );
        if (op.block === "offers" && fact.value.backedBy?.length) pendingBackedBy.push(fact);
        if (op.ref) refs.set(op.ref, fact.id);
        results.push({
          op: "add",
          ...report(fact, { ...(op.ref ? { ref: op.ref } : {}), ...(note ? { note } : {}) }),
        });
      } else if (op.op === "pick") {
        const card = state.cards.find((c) => c.id === op.card && c.type === "ask");
        if (!card) throw new Error(`找不到选项卡 ${op.card}`);
        const options = card.questions.flatMap((q) => q.options);
        for (const label of op.choices ?? []) {
          const option = options.find((o) => o.label === label);
          if (!option)
            throw new Error(
              `卡片 ${op.card} 上没有选项「${label}」，可选：${options.map((o) => o.label).join("、")}`,
            );
          if (!option.writes) throw new Error(`选项「${label}」没有 writes，请用 add 按他的话写`);
          const w = option.writes;
          const fact = addFact(state, {
            block: w.block,
            value: structuredClone(w.value),
            text: w.text,
            origin: "picked",
            quote: `选了：${label}`,
          });
          fact.confirmed = true;
          fact.card = card.id;
          if (w.block === "offers" && fact.value.backedBy?.length) pendingBackedBy.push(fact);
          results.push({ op: "pick", choice: label, ...report(fact) });
        }
      } else if (op.op === "set") {
        const fact = byId(op.fact);
        if (!fact) throw new Error(`找不到 ${op.fact}`);
        const value = { ...fact.value, ...(op.value ?? {}) };
        const errors = validateValue(fact.block, value);
        if (errors.length) throw new Error(errors.join("；"));
        const changed =
          JSON.stringify(value) !== JSON.stringify(fact.value) ||
          (op.text && op.text !== fact.text);
        const offerTouched = touchesOffer(fact.block, fact.value, value);
        const wasHumanApproved = fact.origin === "picked" || Boolean(fact.confirmedAt);
        fact.value = value;
        if (op.text) fact.text = op.text.slice(0, 500);
        if (op.quote) fact.quote = op.quote.slice(0, 200);
        let note = null;
        const backedByHisWords =
          op.origin === "said" && op.quote && !offerTouched && (await quoteIsVerbatim(op.quote));
        if (changed && wasHumanApproved && backedByHisWords) {
          // 本人自己补充或纠正的：照他的话改，直接生效
          fact.origin = "said";
          fact.confirmed = true;
        } else if (changed && wasHumanApproved) {
          // 本人点选或确认过的内容被改写，又没有他的原话撑着：改完要他再看一眼
          fact.origin = "inferred";
          fact.confirmed = false;
          delete fact.confirmedAt;
          note = "这条本人点选或确认过，改动后需要他再确认";
        } else if (op.origin || offerTouched) {
          note = await settle(fact, op.origin ?? fact.origin, op.quote, offerTouched);
        }
        fact.updatedAt = new Date().toISOString();
        if (fact.block === "offers" && op.value?.backedBy) pendingBackedBy.push(fact);
        results.push({ op: "set", ...report(fact, note ? { note } : {}) });
      } else if (op.op === "remove") {
        const fact = byId(op.fact);
        if (!fact) throw new Error(`找不到 ${op.fact}`);
        state.facts = state.facts.filter((f) => f !== fact);
        results.push({ op: "remove", ok: true, id: fact.id });
      } else if (op.op === "confirm") {
        const fact = byId(op.fact);
        if (!fact) throw new Error(`找不到 ${op.fact}`);
        // 确认必须来自本人：这条先出现在确认卡上，之后他回过话。正式前端里由点击“对”直接完成，模型不碰。
        const repliedAt = await latestUserMessageAt();
        const shown = state.cards.some(
          (c) =>
            c.type === "confirm" &&
            c.facts.includes(fact.id) &&
            (!repliedAt || new Date(c.at) < repliedAt),
        );
        if (!shown)
          throw new Error(
            "这条还没经本人确认：先用 ui_confirm_facts 发确认卡，等他回复说对了再 confirm",
          );
        fact.confirmed = true;
        fact.confirmedAt = new Date().toISOString();
        results.push({ op: "confirm", ok: true, id: fact.id });
      } else {
        throw new Error(`不认识的 op：${op.op}`);
      }
    } catch (error) {
      results.push({
        op: op.op,
        ok: false,
        error: error.message,
        ...(op.fact ? { fact: op.fact } : {}),
        ...(op.block ? { block: op.block } : {}),
      });
    }
  }

  for (const fact of pendingBackedBy) {
    const resolved = [];
    for (const ref of fact.value.backedBy) {
      const target = byId(ref);
      if (!target)
        results.push({
          op: "backedBy",
          ok: false,
          id: fact.id,
          error: `backedBy 里的 ${ref} 找不到，已忽略`,
        });
      else if (!EVIDENCE_BLOCKS.includes(target.block)) {
        results.push({
          op: "backedBy",
          ok: false,
          id: fact.id,
          error: `backedBy 只能指向经历或作品，${target.id} 是 ${target.block}，已忽略`,
        });
      } else resolved.push(target.id);
    }
    fact.value.backedBy = resolved;
  }
  return results;
}

function factsOrError(state, ids) {
  const missing = ids.filter((id) => !state.facts.some((f) => f.id === id));
  if (missing.length)
    throw new Error(
      `找不到这些草稿：${missing.join("、")}。先用 profile_get_context 看一下现有的 id。`,
    );
  return ids;
}

const handlers = {
  material_list: async () => ok({ files: await materialList() }),
  material_read: async (state, args) => {
    try {
      return ok(await materialRead(args.file_id));
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  },
  profile_get_context: (state) => ok(context(state)),
  profile_propose: async (state, args) => {
    const results = await propose(state, args.ops ?? []);
    const failed = results.filter((r) => !r.ok).length;
    return ok({
      results,
      stage: state.stage,
      ...(failed ? { note: `${failed} 条没有写进去，按 error 改好后可以重新提交这几条` } : {}),
      checklist: checklist(state),
    });
  },
  ui_ask: (state, args) => {
    for (const q of args.questions ?? []) {
      if (!q.options || q.options.length < 2 || q.options.length > 4)
        throw new Error("每个问题需要 2–4 个选项");
      for (const o of q.options) {
        if (!o.writes) continue;
        const errors = validateValue(o.writes.block, o.writes.value ?? {});
        if (errors.length)
          throw new Error(`选项「${o.label}」的 writes 写不进页面：${errors.join("；")}`);
      }
    }
    const card = addCard(state, "ask", { questions: args.questions });
    return ok({ card: card.id, shown: true, next: "对方的选择会作为下一条消息发回来" });
  },
  ui_confirm_facts: (state, args) => {
    const card = addCard(state, "confirm", {
      facts: factsOrError(state, args.facts ?? []),
      prompt: args.prompt,
    });
    return ok({ card: card.id, shown: true, next: "对方的选择会作为下一条消息发回来" });
  },
  ui_show_preview: (state, args) => {
    const card = addCard(state, "preview", {
      facts: factsOrError(state, args.facts ?? []),
      variant: args.variant,
      caption: args.caption,
    });
    return ok({ card: card.id, shown: true });
  },
  ui_set_stage: (state, args) => {
    if (args.stage === "publish")
      return fail("发布只能由本人在界面上点，不能由你切换。可以告诉对方页面右上角有发布按钮。");
    if (!STAGES.some((s) => s.id === args.stage)) return fail(`没有阶段 ${args.stage}`);
    if (args.stage === "review" && !args.user_asked) {
      const missing = checklist(state).filter((c) => c.required && !c.done);
      if (missing.length) {
        return fail(
          JSON.stringify({
            refused: true,
            missing: missing.map((m) => `${m.label}：已有 ${m.count}，至少 ${m.min}`),
            note: "可以先补问；如果对方明确想先看稿，带上 user_asked:true 再切换。",
          }),
        );
      }
    }
    const from = state.stage;
    state.stage = args.stage;
    addCard(state, "stage", { from, to: args.stage });
    if (args.stage !== "review") return ok({ stage: state.stage });
    // 看初稿是流程里固定的一步：整页预览和联系方式面板由界面自动放出，不靠模型记得
    const shown = [];
    addCard(state, "preview", {
      facts: state.facts.map((f) => f.id),
      variant: "page",
      caption: "整页初稿",
      auto: true,
    });
    shown.push("整页预览");
    if (!state.contactOpened) {
      state.contactOpened = true;
      addCard(state, "contact", {
        reason: "想让别人联系到你，可以在这里自己填，AI 看不到",
        auto: true,
      });
      shown.push("联系方式面板");
    }
    const pending = state.facts.filter((f) => !f.confirmed).map(compactFact);
    return ok({ stage: state.stage, shown_automatically: shown, needs_confirm: pending });
  },
  ui_request_upload: (state, args) => {
    const card = addCard(state, "upload", { kinds: args.kinds, hint: args.hint });
    return ok({
      card: card.id,
      shown: true,
      note: "实验台没有接材料解析，对方可以直接把内容粘贴到对话里",
    });
  },
  ui_open_contact_settings: (state, args) => {
    state.contactOpened = true;
    const card = addCard(state, "contact", { reason: args.reason });
    return ok({ card: card.id, shown: true });
  },
};

const server = new Server(
  { name: "jiaoji-profile-lab", version: "0.1.0" },
  { capabilities: { tools: {} } },
);
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  const handler = handlers[params.name];
  if (!handler) return fail(`没有工具 ${params.name}`);
  const state = load();
  let result;
  try {
    result = await handler(state, params.arguments ?? {});
  } catch (error) {
    result = fail(error instanceof Error ? error.message : String(error));
  }
  state.log.push({
    at: new Date().toISOString(),
    tool: params.name,
    args: params.arguments ?? {},
    ok: !result.isError,
    result: result.content?.[0]?.text?.slice(0, 2000),
  });
  save(state);
  return result;
});

await server.connect(new StdioServerTransport());
