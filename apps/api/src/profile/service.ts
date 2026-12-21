/**
 * 画像领域服务（任务 21）：事实、草稿、版本、确认、发布。
 *
 * - 草稿 = facts 表里没撤回的事实 + layouts 表最新一版版式；每次写入都落一版新的 layouts，版本号就是 draft_version。
 * - AI 只能写草稿（profile.propose）。把事实变成“已确认”只有三条路：本人在卡片上点选（pick）、点“对”（confirm）、自己在界面上改（userEdit）。
 *   模型自己调用 confirm / pick 时，必须是本人在卡片之后回过话。
 * - 发布 = 冻结一组事实修订号 + 一个版式修订号；发布只能由本人点击，没有 AI 工具。
 * - 联系方式永远不进事实（D23）：写入时拦下，让本人去联系方式面板填。
 */
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import {
  builderSessions,
  consents,
  conversations,
  factRevisions,
  facts as factsTable,
  layouts,
  materialChunks,
  materials,
  messages,
  outbox,
  profileHeads,
  publications,
  userAvatars,
  users,
} from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import {
  API_PREFIX,
  AUDIENCE_RANK,
  getBlock,
  listBlocks,
  newBlockId,
  newFactId,
  ProfileData,
  PROFILE_STAGES,
} from "@jiaoji/schema";
import type {
  ChecklistState,
  DraftDigest,
  EventContext,
  Fact,
  LayoutNode,
  LensConfig,
  ProfileStage,
  ProposeInput,
  ProposeResult,
} from "@jiaoji/schema";
import { AppError } from "../app";
import { submittedForAI } from "../materials/service";
import {
  advancedStage,
  checklistOf,
  containsContact,
  defaultLens,
  metaOf,
  orderIndex,
  quoteIsVerbatim,
  stageIndex,
  readinessOf,
  thinNotes,
  toFact,
  touchesOffer,
} from "./model";
import type { FactMeta, FactRow, Origin } from "./model";

type Tx = Db;

function stricter(a: Fact["audience"], b: Fact["audience"]) {
  return AUDIENCE_RANK[a] >= AUDIENCE_RANK[b] ? a : b;
}

export async function publicationDate(db: Db, userId: string) {
  const [head] = await db
    .select({ publishedPubNo: profileHeads.publishedPubNo })
    .from(profileHeads)
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
  if (!head) return undefined;
  if (!head.publishedPubNo) return null;
  const [pub] = await db
    .select({ at: publications.publishedAt })
    .from(publications)
    .where(
      and(
        eq(publications.userId, userId),
        eq(publications.scope, "global"),
        eq(publications.pubNo, head.publishedPubNo),
      ),
    );
  return pub?.at ?? null;
}

export async function unpublish(db: Db, userId: string) {
  await db
    .update(profileHeads)
    .set({ publishedPubNo: null })
    .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
}

export interface Card {
  id: string;
  type: "ask" | "confirm" | "preview" | "contact" | "upload";
  at: string;
  stage: string;
  /** ask：本人点过的选项 */
  answered?: string[];
  [key: string]: unknown;
}

export interface ProposeContext {
  /** ai：模型的调用；user：本人在界面上的操作（不受“本人改过的不能被 AI 改回去”的限制） */
  actor: "ai" | "user";
  runId?: string;
  conversationId?: string;
  turn?: number;
  /** 本人在这场对话里发过的话（已去掉联系方式），用来核对 quote；null = 拿不到，不拦 */
  userTexts?: () => Promise<string[] | null>;
  /** 本人最近一次发消息的时间，用来判断“卡片之后他回过话” */
  latestUserAt?: () => Promise<Date | null>;
  /** 阶段自动推进时通知前端 */
  onStage?: (from: string, to: string) => Promise<void> | void;
}

export interface ServiceOptions {
  clock?: () => Date;
  /** 这位用户当前该用的活动（没有在会话里指定时） */
  defaultEvent?: (userId: string) => Promise<string | null>;
  eventContext?: (eventId: string) => Promise<EventContext | null>;
}

class OpError extends Error {
  constructor(
    public readonly code: ProposeResult["rejected"][number]["code"],
    message: string,
  ) {
    super(message);
  }
}

/** 本人要求限制可见范围的说法；模型收紧可见范围必须带这样的原话 */
/** 同一积木里“是不是同一条”的标签：项目、能给等看标题，经历看角色和时间段 */
function labelKey(block: string, data: Record<string, unknown>): string | undefined {
  const pick = (...keys: string[]) =>
    keys.map((k) => data[k]).find((v) => typeof v === "string" && v.trim()) as string | undefined;
  if (block === "experience") {
    const period = pick("period") ?? [pick("start"), pick("end")].filter(Boolean).join("–");
    return period ? `${pick("title")} · ${period}`.replace(/\s+/g, "") : undefined;
  }
  if (["projects", "offers", "seeking", "interests", "links", "featured", "repos"].includes(block))
    return pick("title", "name")?.replace(/\s+/g, "");
  return undefined;
}

/** text 是这条事实本身的一句话（搜索、推荐、页面兜底都用它），不是“补充项目描述”这样的修改说明 */
const NOTE_LIKE = /^\s*(补充|更新|修改|完善|改写|调整|补全|新增|添加)/u;
function autoText(block: string, data: Record<string, unknown>): string {
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const label = ["title", "name", "headline", "statement", "school", "question", "word", "language"]
    .map((k) => str(data[k]))
    .find(Boolean);
  const detail = [
    data.description,
    Array.isArray(data.details) ? data.details.find((x) => typeof x === "string") : undefined,
    data.detail,
    data.resources,
    data.note,
    data.text,
  ]
    .map(str)
    .find((v) => v && v !== label);
  const text = [label, detail].filter(Boolean).join("：");
  return (text || block).slice(0, 300);
}

const RESTRICT = /只给|仅(限|供|自己)|别让|不要让|不想让|不让|不公开|保密|私密|不要公开|只想让/u;
const THEME = { name: "default", accent: "#6830db", cover: "grid" } as const;
const EVIDENCE_BLOCKS = ["experience", "projects", "featured", "education"];
const CARD_LIMIT = 40;

function issuesText(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return error.issues
    .map((i) => (i.path.length ? `${i.path.join(".")}：${i.message}` : i.message))
    .join("；");
}

/** JSON Pointer 写入：/details/0 */
function setAtPointer(data: Record<string, unknown>, pointer: string, value: unknown) {
  const next = structuredClone(data);
  const parts = pointer
    .split("/")
    .slice(1)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (!parts.length) throw new OpError("validation_failed", "path 不能为空");
  let cursor = next as Record<string, unknown>;
  for (const part of parts.slice(0, -1)) {
    if (cursor[part] === undefined || cursor[part] === null)
      throw new OpError("validation_failed", `path ${pointer} 指向的位置不存在`);
    cursor = cursor[part] as Record<string, unknown>;
  }
  cursor[parts.at(-1)!] = value;
  return next;
}

interface Draft {
  rev: number;
  template: string;
  theme: Record<string, unknown>;
  nodes: LayoutNode[];
  rows: Map<string, FactRow>;
  changed: Map<string, FactRow>;
  layoutChanged: boolean;
}

export function createProfileService(db: Db, options: ServiceOptions = {}) {
  const clock = options.clock ?? (() => new Date());

  /* ------------------------------- 读取 ------------------------------- */

  async function ensureSession(q: Tx, userId: string, lock = false) {
    await q.insert(builderSessions).values({ userId }).onConflictDoNothing();
    const base = q.select().from(builderSessions).where(eq(builderSessions.userId, userId));
    const [row] = await (lock ? base.for("update") : base);
    return row!;
  }

  async function loadDraft(q: Tx, userId: string): Promise<Draft> {
    const rows = await q
      .select()
      .from(factsTable)
      .where(and(eq(factsTable.userId, userId), ne(factsTable.status, "withdrawn")));
    const [layout] = await q
      .select()
      .from(layouts)
      .where(and(eq(layouts.userId, userId), eq(layouts.scope, "global")))
      .orderBy(desc(layouts.rev))
      .limit(1);
    return {
      rev: layout?.rev ?? 0,
      template: layout?.template ?? "manual",
      theme: (layout?.theme as Record<string, unknown>) ?? { ...THEME },
      nodes: ((layout?.tree as LayoutNode[]) ?? []).map((n) => ({ ...n })),
      rows: new Map(rows.map((r) => [r.id, r])),
      changed: new Map(),
      layoutChanged: false,
    };
  }

  /** 活动已经结束了吗（结束后画像照样能做，只是不再带这场活动的信息） */
  const endedEvent = (found: { ends_at?: string | undefined } | null) =>
    Boolean(found?.ends_at && Date.parse(found.ends_at) < clock().getTime());

  async function eventFor(sessionEventId: string | null, userId: string) {
    const eventId = sessionEventId ?? (await options.defaultEvent?.(userId)) ?? null;
    const found = eventId && options.eventContext ? await options.eventContext(eventId) : null;
    return { eventId, event: found && !endedEvent(found) ? found : null };
  }

  /**
   * 这个人的画像用哪个镜头。事务里不能再去查别的服务（活动）：那会在事务占着连接时再要一个连接，
   * 并发一多连接池就会互相等死。所以要先在事务外 `prefetchLens`，事务里把结果传进来直接用。
   */
  async function prefetchLens(userId: string) {
    const [row] = await db
      .select({ eventId: builderSessions.eventId })
      .from(builderSessions)
      .where(eq(builderSessions.userId, userId));
    const sessionEventId = row?.eventId ?? null;
    return { sessionEventId, ...(await eventFor(sessionEventId, userId)) };
  }

  async function lensFor(
    userId: string,
    session: typeof builderSessions.$inferSelect,
    pre?: Awaited<ReturnType<typeof prefetchLens>>,
  ) {
    // 事务外算好的结果还对得上这个会话（没有被别处改过活动）就直接用，否则现查一次
    const { eventId, event } =
      pre && pre.sessionEventId === (session.eventId ?? null)
        ? pre
        : await eventFor(session.eventId ?? null, userId);
    const lens: LensConfig = event?.profile.lens ?? defaultLens();
    return { eventId: event ? eventId : null, event, lens };
  }

  const hasAvatar = async (q: Tx, userId: string) =>
    Boolean(
      (
        await q
          .select({ id: userAvatars.userId })
          .from(userAvatars)
          .where(eq(userAvatars.userId, userId))
      )[0],
    );

  async function checklistFor(
    q: Tx,
    userId: string,
    draft: Draft,
    session: typeof builderSessions.$inferSelect,
    lens: LensConfig,
  ): Promise<ChecklistState> {
    return checklistOf({
      lens,
      stage: session.stage,
      facts: [...draft.rows.values()],
      contactOpened: session.contactOpened,
      hasPhoto: await hasAvatar(q, userId),
    });
  }

  async function ownerOf(q: Tx, userId: string) {
    const [user] = await q.select().from(users).where(eq(users.id, userId));
    if (!user) throw new AppError("not_found", "找不到这位用户");
    const [avatar] = await q
      .select({ at: userAvatars.updatedAt })
      .from(userAvatars)
      .where(eq(userAvatars.userId, userId));
    return {
      handle: user.handle ?? undefined,
      displayName: user.displayName,
      avatar:
        avatar && user.handle
          ? {
              src: `${API_PREFIX}/avatars/${user.handle}?v=${avatar.at.getTime()}`,
              alt: user.displayName,
            }
          : undefined,
    };
  }

  /** 把草稿拼成 profileData（本人视图，草稿也在里面）。写不进积木 schema 的旧数据跳过，不让整页挂掉 */
  function assemble(
    owner: Awaited<ReturnType<typeof ownerOf>>,
    draft: Draft,
    lens: LensConfig,
    extra: { publishedNo?: number } = {},
  ) {
    const items: Fact[] = [];
    for (const row of draft.rows.values()) {
      const fact = toFact(row);
      const def = getBlock(fact.block);
      if (def?.item?.safeParse(fact.data).success) items.push(fact);
    }
    const ids = new Set(items.map((f) => f.id));
    const blocks = draft.nodes.map((n) => ({
      ...n,
      factIds: n.factIds.filter((id) => ids.has(id)),
    }));
    return ProfileData.parse({
      schemaVersion: 2,
      owner,
      scope: "global",
      lens: lens.lens,
      layout: { template: draft.template, theme: draft.theme, blocks },
      facts: items,
      meta: {
        draftVersion: draft.rev,
        publishedNo: extra.publishedNo,
        updatedAt: clock().toISOString(),
        view: "owner",
      },
    });
  }

  /* ------------------------------- 写入 ------------------------------- */

  /** 一个积木类型在版式里的位置：按镜头给的顺序插入 */
  function newNode(
    draft: Draft,
    lens: LensConfig,
    type: string,
    extra: Partial<LayoutNode> = {},
  ): LayoutNode {
    const def = getBlock(type)!;
    const node: LayoutNode = {
      id: newBlockId(),
      type,
      title: lens.blocks[type]?.title,
      factIds: [],
      props: {},
      hidden: false,
      userLocked: false,
      ...extra,
    };
    if (def.variants.length && !node.variant && extra.variant) node.variant = extra.variant;
    const at = draft.nodes.findIndex((n) => orderIndex(lens, n.type) > orderIndex(lens, type));
    if (at < 0) draft.nodes.push(node);
    else draft.nodes.splice(at, 0, node);
    draft.layoutChanged = true;
    return node;
  }

  function nodeFor(
    draft: Draft,
    lens: LensConfig,
    block: string,
    place?: { block_id?: string; index?: number },
    refs?: Map<string, string>,
  ) {
    const wanted = place?.block_id ? (refs?.get(place.block_id) ?? place.block_id) : undefined;
    let node = wanted
      ? draft.nodes.find((n) => n.id === wanted)
      : draft.nodes.find((n) => n.type === block);
    if (wanted && !node) throw new OpError("not_found", `找不到积木 ${wanted}`);
    if (node && node.type !== block)
      throw new OpError(
        "validation_failed",
        `积木 ${node.id} 是 ${node.type}，放不了 ${block} 的事实`,
      );
    node ??= newNode(draft, lens, block);
    return node;
  }

  function place(
    draft: Draft,
    lens: LensConfig,
    row: FactRow,
    where?: { block_id?: string; index?: number },
    refs?: Map<string, string>,
  ) {
    const def = getBlock(row.blockType)!;
    const node = nodeFor(draft, lens, row.blockType, where, refs);
    if (def.cardinality === "one" && node.factIds.length >= 1) {
      throw new OpError(
        "validation_failed",
        `${def.label}只能有一条，已经有了（${node.factIds[0]}），请用 set 修改它`,
      );
    }
    if (def.maxFacts !== undefined && node.factIds.length >= def.maxFacts) {
      throw new OpError("validation_failed", `${def.label}最多 ${def.maxFacts} 条，已经满了`);
    }
    const index = where?.index ?? node.factIds.length;
    node.factIds.splice(Math.min(index, node.factIds.length), 0, row.id);
    draft.layoutChanged = true;
  }

  function unplace(draft: Draft, id: string) {
    for (const node of draft.nodes) {
      const i = node.factIds.indexOf(id);
      if (i >= 0) {
        node.factIds.splice(i, 1);
        draft.layoutChanged = true;
      }
    }
  }

  function touch(draft: Draft, row: FactRow, now: Date) {
    row.rev += 1;
    row.updatedAt = now;
    draft.rows.set(row.id, row);
    draft.changed.set(row.id, row);
  }

  function meta(row: FactRow, patch: Partial<FactMeta>) {
    row.sourceRef = { ...metaOf(row), ...patch };
  }

  /** 写入后的确认状态：本人原话核对得上、或本人点选的，直接生效；其余等本人确认 */
  function settle(
    row: FactRow,
    origin: Origin,
    verbatim: boolean,
    promise: boolean,
  ): string | null {
    if (origin !== "picked" && origin !== "user" && promise) {
      meta(row, { origin });
      row.status = "draft";
      return "“能给”的内容要本人点选或确认后才上页面：用 ui.confirm_facts 请他看一眼，或者下次放进 ui.ask 的 writes";
    }
    if ((origin === "said" || origin === "material") && !verbatim) {
      meta(row, { origin: "inferred" });
      row.status = "draft";
      return origin === "said"
        ? "quote 在对方的消息里找不到原文，已按 inferred 处理，需要他确认"
        : "quote 在这份资料里找不到原文，已按 inferred 处理，需要他确认";
    }
    meta(row, { origin });
    row.status = origin === "inferred" ? "draft" : "confirmed";
    if (row.status === "confirmed") meta(row, { confirmedAt: clock().toISOString() });
    return null;
  }

  function validateItem(block: string, value: unknown, text?: string) {
    const def = getBlock(block);
    if (!def?.item) {
      const names = listBlocks()
        .filter((b) => b.item)
        .map((b) => b.type)
        .join("、");
      throw new OpError("validation_failed", `没有可以挂事实的积木 ${block}，可用：${names}`);
    }
    const parsed = def.item.safeParse(value);
    if (!parsed.success)
      throw new OpError("validation_failed", `${block}：${issuesText(parsed.error)}`);
    if (containsContact(parsed.data) || (text && containsContact(text))) {
      throw new OpError(
        "validation_failed",
        "内容里像是有微信、手机号或邮箱。联系方式请让本人在联系方式面板里填（ui.open_contact_settings），不要写进页面",
      );
    }
    return { def, data: parsed.data as Record<string, unknown> };
  }

  function rowFor(
    userId: string,
    block: string,
    data: Record<string, unknown>,
    text: string,
    init: {
      eventId: string | null;
      audience?: string;
      origin: Origin;
      src?: FactMeta["src"];
      quote?: string;
      card?: string;
      by: "ai" | "user";
      now: Date;
    },
  ): FactRow {
    const def = getBlock(block)!;
    const eventScoped = Boolean(def.eventScoped) && init.eventId !== null;
    const row: FactRow = {
      id: newFactId(),
      userId,
      role: def.role,
      blockType: block,
      text: text.trim().slice(0, 500),
      data,
      audience: (init.audience ?? (eventScoped ? "event" : "public")) as FactRow["audience"],
      aiUse: ["build", "match_rank", "match_cite"],
      eventId: eventScoped ? init.eventId : null,
      sourceKind: init.src?.kind ?? "interview",
      sourceRef: {
        src: init.src,
        origin: init.origin,
        quote: init.quote,
        card: init.card,
        by: init.by,
      } satisfies FactMeta,
      status: "draft",
      rev: 0,
      updatedAt: init.now,
    };
    return row;
  }

  /** 落库：改动过的事实（带修订记录）、新的版式版本、阶段 */
  async function save(
    q: Tx,
    userId: string,
    draft: Draft,
    session: typeof builderSessions.$inferSelect,
    lens: LensConfig,
    actor: string,
  ) {
    for (const row of draft.changed.values()) {
      await q
        .insert(factsTable)
        .values(row)
        .onConflictDoUpdate({ target: factsTable.id, set: row });
      await q.insert(factRevisions).values({
        factId: row.id,
        rev: row.rev,
        text: row.text,
        data: row.data,
        audience: row.audience,
        aiUse: row.aiUse,
        actor,
      });
    }
    if (draft.changed.size || draft.layoutChanged || draft.rev === 0) {
      draft.rev += 1;
      await q.insert(layouts).values({
        userId,
        scope: "global",
        rev: draft.rev,
        template: draft.template,
        theme: draft.theme,
        tree: draft.nodes,
        actor,
      });
      await q
        .insert(profileHeads)
        .values({ userId, scope: "global", draftLayoutRev: draft.rev })
        .onConflictDoUpdate({
          target: [profileHeads.userId, profileHeads.scope],
          set: { draftLayoutRev: draft.rev },
        });
    }
    await q
      .update(builderSessions)
      .set({
        stage: session.stage,
        cards: session.cards,
        contactOpened: session.contactOpened,
        eventId: session.eventId,
        updatedAt: clock(),
      })
      .where(eq(builderSessions.userId, userId));
    void lens;
  }

  /** 第一次进来时给一份空草稿：只有“联系我”的入口，其余积木随事实出现 */
  function seedLayout(draft: Draft, lens: LensConfig) {
    if (draft.nodes.length === 0) {
      draft.template =
        lens.default_layout === "manual" || lens.default_layout === "card"
          ? lens.default_layout
          : "manual";
      newNode(draft, lens, "contact");
    }
  }

  /* ------------------------------- 卡片 ------------------------------- */

  function pushCard(
    session: typeof builderSessions.$inferSelect,
    type: Card["type"],
    body: Record<string, unknown>,
  ): Card {
    const card: Card = {
      id: randomUUID(),
      type,
      at: clock().toISOString(),
      stage: session.stage,
      ...body,
    };
    const cards = ((session.cards as Card[]) ?? []).concat(card);
    session.cards = cards.slice(-CARD_LIMIT);
    return card;
  }

  /** 本人的、已解析好的资料的正文（链接抓取的网页也在这里）；别人的资料、没解析好的、已撤回的都读不到 */
  async function materialTexts(userId: string, ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!ids.length) return out;
    const rows = await db
      .select({ id: materials.id })
      .from(materials)
      .where(
        and(
          eq(materials.userId, userId),
          eq(materials.status, "ready"),
          inArray(materials.id, ids),
        ),
      );
    for (const { id } of rows) {
      const chunks = await db
        .select({ text: materialChunks.text })
        .from(materialChunks)
        .where(eq(materialChunks.materialId, id))
        .orderBy(asc(materialChunks.seq));
      out.set(id, chunks.map((c) => c.text ?? "").join("\n"));
    }
    return out;
  }

  /* ------------------------------- propose ------------------------------- */

  async function propose(
    userId: string,
    input: ProposeInput,
    ctx: ProposeContext,
  ): Promise<ProposeResult> {
    // 对话记录在事务外读好：事务里不能再走另一条连接
    const spoken = ctx.userTexts ? await ctx.userTexts() : null;
    const lastSpoken = ctx.latestUserAt ? await ctx.latestUserAt() : null;
    // 来自资料的内容：资料必须是本人自己的、已解析好的；原文在事务外读好
    const wanted = new Set<string>();
    for (const op of input.ops) {
      if (
        (op.op === "add" || op.op === "set") &&
        op.origin === "material" &&
        op.src &&
        "materialId" in op.src &&
        op.src.materialId
      ) {
        wanted.add(op.src.materialId);
      }
    }
    const sources = await materialTexts(userId, [...wanted]);
    const pre = await prefetchLens(userId);
    return db.transaction(async (tx) => {
      const q = tx as unknown as Tx;
      const session = await ensureSession(q, userId, true);
      const { eventId, lens } = await lensFor(userId, session, pre);
      const draft = await loadDraft(q, userId);
      seedLayout(draft, lens);
      const now = clock();
      const actor = ctx.actor === "user" ? "user" : `ai:${ctx.runId ?? "unknown"}`;
      const refs = new Map<string, string>();
      const applied: ProposeResult["applied"] = [];
      const rejected: ProposeResult["rejected"] = [];
      const notes: string[] = [];
      const backed: FactRow[] = [];
      const resolve = (id: string) => refs.get(id) ?? id;
      const rowOf = (id: string) => {
        const row = draft.rows.get(resolve(id));
        if (!row)
          throw new OpError("not_found", `找不到 ${id}。先用 profile.get_draft 看一下现有的 id`);
        return row;
      };
      const lockedByUser = (row: FactRow) => {
        if (ctx.actor === "ai" && metaOf(row).by === "user") {
          throw new OpError(
            "user_locked",
            `本人刚手动改过 ${row.id}，请以现有内容为准，不要再改回去`,
          );
        }
      };
      /** 来自资料的写入必须带上本人已解析好的资料作为出处，并返回它的正文 */
      const materialOf = (src: unknown): string => {
        const id =
          src && typeof src === "object" && "materialId" in src
            ? String((src as { materialId?: string }).materialId ?? "")
            : "";
        const text = sources.get(id);
        if (text === undefined) {
          throw new OpError(
            "validation_failed",
            "来自资料的内容要在 src 里带上 file 或 link 的 materialId，而且得是他自己上传、已经解析好的资料。先用 material.list 看一下；读不到的资料请他把内容贴到对话里",
          );
        }
        return text;
      };
      const verbatim = async (quote?: string) => (quote ? quoteIsVerbatim(quote, spoken) : false);
      const userRepliedAfter = async (at: string) =>
        lastSpoken !== null && new Date(at) < lastSpoken;
      const advance = async (block: string, origin: Origin) => {
        // 资料一次性导入会写进很多种积木，不代表对话走到了那里；只有对话里写进的内容推进阶段
        if (origin === "material") return;
        const to = advancedStage(session.stage, block);
        if (!to) return;
        const from = session.stage;
        session.stage = to;
        await ctx.onStage?.(from, to);
      };

      for (const [index, op] of input.ops.entries()) {
        try {
          switch (op.op) {
            case "add": {
              if (containsContact(op.quote))
                throw new OpError("validation_failed", "quote 里像是有联系方式");
              const { def, data } = validateItem(op.block, op.value, op.text);
              const fromMaterial = op.origin === "material" ? materialOf(op.src) : undefined;
              // 同一个项目、同一份“能给”不要写两条：补充说明改写原来那条的描述（set）。试跑里“城市噪声地图”被 add 了两次
              if (def.cardinality === "many") {
                const key = labelKey(op.block, data);
                const twin =
                  key &&
                  [...draft.rows.values()].find(
                    (r) =>
                      r.status !== "withdrawn" &&
                      r.blockType === op.block &&
                      labelKey(r.blockType, r.data as Record<string, unknown>) === key,
                  );
                if (twin)
                  throw new OpError(
                    "conflict",
                    `已经有同名的「${key}」（${twin.id}）。补充内容用 set 改它的 ${op.block === "experience" ? "details" : "description"}，不要再 add 一条`,
                  );
              }
              if (def.eventScoped && !eventId)
                notes.push("现在没有绑定活动，这条按通用内容保存，不限定在某场活动");
              // 可见范围由本人决定：模型自己收紧（试跑里它给封面都写了“仅同场”）会让页面对外一片空白。没有本人原话撑着就按默认
              let audience = op.audience;
              if (
                audience &&
                ctx.actor === "ai" &&
                !(RESTRICT.test(op.quote ?? "") && (await verbatim(op.quote)))
              ) {
                notes.push(
                  "没有本人要求收紧的原话，可见范围按默认保存；不要自己收紧可见范围，他说了“只给部分人看”再带上那句原话",
                );
                audience = undefined;
              }
              let text = op.text;
              if (NOTE_LIKE.test(text) || text.trim().length < 4) {
                text = autoText(op.block, data as Record<string, unknown>);
                notes.push("text 要写这条事实本身，不是“补充…”这样的修改说明，已按内容自动生成");
              }
              const row = rowFor(userId, op.block, data, text, {
                eventId: op.scope === "global" ? null : eventId,
                audience,
                origin: op.origin,
                src:
                  op.src ??
                  (ctx.turn !== undefined
                    ? { kind: "interview", turn: ctx.turn }
                    : { kind: "interview" }),
                quote: op.quote?.slice(0, 200),
                by: ctx.actor,
                now,
              });
              place(draft, lens, row, op.place, refs);
              const note = settle(
                row,
                op.origin,
                op.origin === "material"
                  ? Boolean(op.quote && quoteIsVerbatim(op.quote, [fromMaterial!]))
                  : op.origin === "said" && (await verbatim(op.quote)),
                touchesOffer(op.block, undefined, data),
              );
              touch(draft, row, now);
              if (op.ref) refs.set(op.ref, row.id);
              if (
                op.block === "offers" &&
                Array.isArray((data as { backedBy?: unknown }).backedBy) &&
                (data as { backedBy: unknown[] }).backedBy.length
              )
                backed.push(row);
              await advance(op.block, op.origin);
              applied.push({
                index,
                fact_id: row.id as never,
                ref: op.ref,
                needs_confirm: row.status !== "confirmed" || undefined,
                note: note ?? undefined,
              });
              break;
            }
            case "set": {
              const row = rowOf(op.fact);
              lockedByUser(row);
              const before = (row.data ?? {}) as Record<string, unknown>;
              let next: Record<string, unknown>;
              if (op.path) next = setAtPointer(before, op.path, op.value);
              else if (op.value && typeof op.value === "object" && !Array.isArray(op.value))
                next = { ...before, ...(op.value as Record<string, unknown>) };
              else
                throw new OpError(
                  "validation_failed",
                  "value 应为对象（只放要改的字段）；改某个字段用 path",
                );
              const { data } = validateItem(row.blockType, next, op.text);
              if (containsContact(op.quote))
                throw new OpError("validation_failed", "quote 里像是有联系方式");
              const changed =
                JSON.stringify(data) !== JSON.stringify(before) ||
                Boolean(op.text && op.text !== row.text);
              const promise = touchesOffer(row.blockType, before, data);
              const m = metaOf(row);
              const humanApproved =
                m.origin === "picked" || m.origin === "user" || Boolean(m.confirmedAt);
              row.data = data;
              if (op.text) {
                if (NOTE_LIKE.test(op.text) || op.text.trim().length < 4) {
                  row.text = autoText(row.blockType, data as Record<string, unknown>);
                  notes.push("text 要写这条事实本身，不是“补充…”这样的修改说明，已按内容自动生成");
                } else row.text = op.text.slice(0, 500);
              }
              let note: string | null = null;
              const hisWords = op.origin === "said" && !promise && (await verbatim(op.quote));
              if (changed && humanApproved && hisWords) {
                // 本人自己补充或纠正的：照他的话改，直接生效
                meta(row, { origin: "said", quote: op.quote?.slice(0, 200), by: ctx.actor });
                row.status = "confirmed";
              } else if (changed && humanApproved) {
                // 本人点选或确认过的内容被改写，又没有他的原话撑着：改完要他再看一眼
                meta(row, { origin: "inferred", by: ctx.actor, confirmedAt: undefined });
                row.status = "draft";
                note = "这条本人点选或确认过，改动后需要他再确认";
              } else if (op.origin || promise) {
                const fromMaterial = op.origin === "material" ? materialOf(op.src) : undefined;
                const exact =
                  fromMaterial !== undefined
                    ? Boolean(op.quote && quoteIsVerbatim(op.quote, [fromMaterial]))
                    : op.origin === "said" && (await verbatim(op.quote));
                note = settle(row, op.origin ?? m.origin, exact, promise);
                meta(row, {
                  by: ctx.actor,
                  ...(op.quote ? { quote: op.quote.slice(0, 200) } : {}),
                });
              } else {
                meta(row, { by: ctx.actor });
              }
              touch(draft, row, now);
              if (
                row.blockType === "offers" &&
                (op.value as { backedBy?: unknown } | undefined)?.backedBy
              )
                backed.push(row);
              applied.push({
                index,
                fact_id: row.id as never,
                needs_confirm: row.status !== "confirmed" || undefined,
                note: note ?? undefined,
              });
              break;
            }
            case "remove": {
              const row = rowOf(op.fact);
              lockedByUser(row);
              row.status = "withdrawn";
              unplace(draft, row.id);
              touch(draft, row, now);
              draft.rows.delete(row.id);
              applied.push({ index, fact_id: row.id as never });
              break;
            }
            case "confirm": {
              const row = rowOf(op.fact);
              // 确认必须来自本人：这条先出现在确认卡上，之后他回过话。界面上点“对”由 confirm() 直接完成，不走这里
              const cards = ((session.cards as Card[]) ?? []).filter(
                (c) => c.type === "confirm" && (c.facts as string[]).includes(row.id),
              );
              let shown = false;
              for (const card of cards) if (await userRepliedAfter(card.at)) shown = true;
              if (ctx.actor === "ai" && !shown) {
                throw new OpError(
                  "forbidden",
                  "这条还没经本人确认：先用 ui.confirm_facts 发确认卡，等他回复说对了再 confirm",
                );
              }
              row.status = "confirmed";
              meta(row, { confirmedAt: now.toISOString(), by: ctx.actor });
              touch(draft, row, now);
              applied.push({ index, fact_id: row.id as never });
              break;
            }
            case "pick": {
              const card = ((session.cards as Card[]) ?? []).find(
                (c) => c.id === op.card && c.type === "ask",
              );
              if (!card) throw new OpError("not_found", `找不到选项卡 ${op.card}`);
              if (ctx.actor === "ai" && !(await userRepliedAfter(card.at))) {
                throw new OpError("forbidden", "还没收到他的选择：卡片发出去以后他没有回过话");
              }
              const picked = pickInto(
                userId,
                session,
                draft,
                lens,
                eventId,
                card,
                op.choices,
                ctx,
                now,
                refs,
              );
              for (const p of picked.applied) applied.push({ index, ...p });
              notes.push(...picked.notes);
              for (const row of picked.rows) {
                if (row.blockType === "offers") backed.push(row);
                await advance(row.blockType, "picked");
              }
              break;
            }
            case "add_block": {
              const def = getBlock(op.type);
              if (!def) throw new OpError("validation_failed", `没有积木 ${op.type}`);
              if (op.variant && !def.variants.includes(op.variant))
                throw new OpError(
                  "validation_failed",
                  `积木 ${op.type} 没有变体 ${op.variant}（可选：${def.variants.join("、")}）`,
                );
              const node = newNode(draft, lens, op.type, {
                variant: op.variant,
                title: op.title ?? lens.blocks[op.type]?.title,
              });
              if (op.after) {
                const at = draft.nodes.findIndex((n) => n.id === op.after);
                if (at >= 0) {
                  draft.nodes.splice(draft.nodes.indexOf(node), 1);
                  draft.nodes.splice(at + 1, 0, node);
                }
              }
              if (op.ref) refs.set(op.ref, node.id);
              applied.push({ index, block_id: node.id as never, ref: op.ref });
              break;
            }
            case "set_block": {
              const node = draft.nodes.find((n) => n.id === resolve(op.block_id));
              if (!node) throw new OpError("not_found", `找不到积木 ${op.block_id}`);
              if (ctx.actor === "ai" && node.userLocked)
                throw new OpError("user_locked", `本人手动调整过积木 ${node.id}，不要再改`);
              const def = getBlock(node.type)!;
              if (op.variant) {
                if (!def.variants.includes(op.variant))
                  throw new OpError(
                    "validation_failed",
                    `积木 ${node.type} 没有变体 ${op.variant}（可选：${def.variants.join("、")}）`,
                  );
                node.variant = op.variant;
              }
              if (op.title !== undefined) node.title = op.title;
              if (op.props) {
                const parsed = def.props.safeParse({ ...node.props, ...op.props });
                if (!parsed.success)
                  throw new OpError(
                    "validation_failed",
                    `${node.type}.props：${issuesText(parsed.error)}`,
                  );
                node.props = parsed.data as Record<string, unknown>;
              }
              if (op.hidden !== undefined) node.hidden = op.hidden;
              draft.layoutChanged = true;
              applied.push({ index, block_id: node.id as never });
              break;
            }
            case "move_block": {
              const at = draft.nodes.findIndex((n) => n.id === resolve(op.block_id));
              if (at < 0) throw new OpError("not_found", `找不到积木 ${op.block_id}`);
              const [node] = draft.nodes.splice(at, 1);
              if (ctx.actor === "ai" && node!.userLocked) {
                draft.nodes.splice(at, 0, node!);
                throw new OpError("user_locked", `本人手动调整过积木 ${node!.id}，不要再改`);
              }
              draft.nodes.splice(Math.min(op.index, draft.nodes.length), 0, node!);
              draft.layoutChanged = true;
              applied.push({ index, block_id: node!.id as never });
              break;
            }
            case "remove_block": {
              const at = draft.nodes.findIndex((n) => n.id === resolve(op.block_id));
              if (at < 0) throw new OpError("not_found", `找不到积木 ${op.block_id}`);
              const node = draft.nodes[at]!;
              if (node.factIds.length)
                throw new OpError(
                  "conflict",
                  `积木 ${node.id} 里还有 ${node.factIds.length} 条事实，先用 remove 删掉它们`,
                );
              draft.nodes.splice(at, 1);
              draft.layoutChanged = true;
              applied.push({ index, block_id: node.id as never });
              break;
            }
          }
        } catch (error) {
          if (!(error instanceof OpError)) throw error;
          rejected.push({ index, code: error.code, message: error.message });
        }
      }

      // “能给”的 backedBy：只能指向经历或作品，找不到的忽略并说明
      for (const row of backed) {
        const data = { ...((row.data ?? {}) as Record<string, unknown>) };
        const wanted = (data.backedBy as string[] | undefined) ?? [];
        const kept: string[] = [];
        for (const ref of wanted) {
          const target = draft.rows.get(resolve(ref));
          if (!target) notes.push(`backedBy 里的 ${ref} 找不到，已忽略`);
          else if (!EVIDENCE_BLOCKS.includes(target.blockType))
            notes.push(`backedBy 只能指向经历或作品，${target.id} 是 ${target.blockType}，已忽略`);
          else kept.push(target.id);
        }
        data.backedBy = kept;
        row.data = data;
        draft.changed.set(row.id, row);
      }

      await save(q, userId, draft, session, lens, actor);
      return {
        draft_version: draft.rev,
        applied,
        rejected,
        notes,
        // 这次动过的事实里内容太薄的：让模型接着问、补完，而不是留着光秃秃的标题
        thin: thinNotes([...draft.changed.values()].filter((r) => r.status !== "withdrawn")).slice(
          0,
          8,
        ),
        checklist: await checklistFor(q, userId, draft, session, lens),
      };
    });
  }

  /** 把选项卡上点中的选项原样写进页面（origin = picked，直接生效） */
  function pickInto(
    userId: string,
    session: typeof builderSessions.$inferSelect,
    draft: Draft,
    lens: LensConfig,
    eventId: string | null,
    card: Card,
    choices: string[],
    ctx: ProposeContext,
    now: Date,
    refs?: Map<string, string>,
  ) {
    const options = (
      (card.questions as Array<{
        options: Array<{
          label: string;
          writes?: { block: string; value: Record<string, unknown>; text: string };
        }>;
      }>) ?? []
    ).flatMap((q) => q.options);
    const done = new Set(card.answered ?? []);
    const applied: Array<Partial<ProposeResult["applied"][number]>> = [];
    const notes: string[] = [];
    const rows: FactRow[] = [];
    for (const label of choices) {
      if (done.has(label)) {
        notes.push(`「${label}」已经写进页面了`);
        continue;
      }
      const option = options.find((o) => o.label === label);
      if (!option)
        throw new OpError(
          "validation_failed",
          `卡片 ${card.id} 上没有选项「${label}」，可选：${options.map((o) => o.label).join("、")}`,
        );
      if (!option.writes)
        throw new OpError("validation_failed", `选项「${label}」没有 writes，请用 add 按他的话写`);
      const w = option.writes;
      const { data } = validateItem(w.block, structuredClone(w.value), w.text);
      // 只能有一条的积木（封面、这次来）已经有了：本人点选就是要换成这一条，改写原来那条而不是报错
      const existing =
        getBlock(w.block)?.cardinality === "one"
          ? draft.nodes.find((n) => n.type === w.block)?.factIds[0]
          : undefined;
      const current = existing ? draft.rows.get(existing) : undefined;
      if (current) {
        current.data = data;
        current.text = w.text.trim().slice(0, 500);
        current.status = "confirmed";
        meta(current, {
          origin: "picked",
          quote: `选了：${label}`,
          card: card.id,
          by: "user",
          confirmedAt: now.toISOString(),
        });
        touch(draft, current, now);
        rows.push(current);
        done.add(label);
        applied.push({ fact_id: current.id as never, choice: label });
        continue;
      }
      const row = rowFor(userId, w.block, data, w.text, {
        eventId,
        origin: "picked",
        src: ctx.turn !== undefined ? { kind: "interview", turn: ctx.turn } : { kind: "interview" },
        quote: `选了：${label}`,
        card: card.id,
        by: "user",
        now,
      });
      place(draft, lens, row, undefined, refs);
      row.status = "confirmed";
      meta(row, { confirmedAt: now.toISOString() });
      touch(draft, row, now);
      rows.push(row);
      done.add(label);
      applied.push({ fact_id: row.id as never, choice: label });
    }
    card.answered = [...done];
    session.cards = ((session.cards as Card[]) ?? []).map((c) => (c.id === card.id ? card : c));
    return { applied, notes, rows };
  }

  /* ------------------------------- 本人的操作 ------------------------------- */

  /** 界面上点选项卡：服务端直接写入 */
  async function pick(userId: string, cardId: string, choices: string[]) {
    const pre = await prefetchLens(userId);
    return db.transaction(async (tx) => {
      const q = tx as unknown as Tx;
      const session = await ensureSession(q, userId, true);
      const { eventId, lens } = await lensFor(userId, session, pre);
      const draft = await loadDraft(q, userId);
      seedLayout(draft, lens);
      const card = ((session.cards as Card[]) ?? []).find(
        (c) => c.id === cardId && c.type === "ask",
      );
      if (!card) throw new AppError("not_found", "找不到这张选项卡");
      let result: ReturnType<typeof pickInto>;
      try {
        result = pickInto(
          userId,
          session,
          draft,
          lens,
          eventId,
          card,
          choices,
          { actor: "user" },
          clock(),
        );
      } catch (error) {
        if (error instanceof OpError) throw new AppError("validation_failed", error.message);
        throw error;
      }
      for (const row of result.rows) {
        const to = advancedStage(session.stage, row.blockType);
        if (to) session.stage = to;
      }
      await save(q, userId, draft, session, lens, "user");
      return { notes: result.notes, applied: result.applied };
    });
  }

  /** 界面上点“对”：把这些事实标成已确认 */
  async function confirm(userId: string, ids: string[]) {
    const pre = await prefetchLens(userId);
    return db.transaction(async (tx) => {
      const q = tx as unknown as Tx;
      const session = await ensureSession(q, userId, true);
      const { lens } = await lensFor(userId, session, pre);
      const draft = await loadDraft(q, userId);
      const now = clock();
      const done: string[] = [];
      for (const id of ids) {
        const row = draft.rows.get(id);
        if (!row) continue;
        row.status = "confirmed";
        meta(row, { confirmedAt: now.toISOString() });
        touch(draft, row, now);
        done.push(id);
      }
      await save(q, userId, draft, session, lens, "user");
      return { confirmed: done };
    });
  }

  /** 界面上点“不要”：撤回这些事实 */
  async function reject(userId: string, ids: string[]) {
    const pre = await prefetchLens(userId);
    return db.transaction(async (tx) => {
      const q = tx as unknown as Tx;
      const session = await ensureSession(q, userId, true);
      const { lens } = await lensFor(userId, session, pre);
      const draft = await loadDraft(q, userId);
      const now = clock();
      const done: string[] = [];
      for (const id of ids) {
        const row = draft.rows.get(id);
        if (!row) continue;
        row.status = "withdrawn";
        unplace(draft, id);
        touch(draft, row, now);
        draft.rows.delete(id);
        done.push(id);
      }
      await save(q, userId, draft, session, lens, "user");
      return { withdrawn: done };
    });
  }

  /** 本人在界面上直接改一条：校验后标成已确认，AI 之后不能改回去 */
  async function userEdit(
    userId: string,
    id: string,
    patch: { text?: string; data?: Record<string, unknown>; audience?: Fact["audience"] },
  ) {
    const pre = await prefetchLens(userId);
    return db.transaction(async (tx) => {
      const q = tx as unknown as Tx;
      const session = await ensureSession(q, userId, true);
      const { lens } = await lensFor(userId, session, pre);
      const draft = await loadDraft(q, userId);
      const row = draft.rows.get(id);
      if (!row) throw new AppError("not_found", "找不到这条内容");
      try {
        const next = patch.data
          ? { ...((row.data ?? {}) as Record<string, unknown>), ...patch.data }
          : ((row.data ?? {}) as Record<string, unknown>);
        const { data } = validateItem(row.blockType, next, patch.text);
        row.data = data;
      } catch (error) {
        if (error instanceof OpError) throw new AppError("validation_failed", error.message);
        throw error;
      }
      if (patch.text) row.text = patch.text.slice(0, 500);
      if (patch.audience) row.audience = patch.audience;
      row.status = "confirmed";
      row.sourceKind = "user_edit";
      meta(row, {
        origin: "user",
        by: "user",
        src: { kind: "user_edit" },
        confirmedAt: clock().toISOString(),
      });
      touch(draft, row, clock());
      await save(q, userId, draft, session, lens, "user");
      return { fact: toFact(row) };
    });
  }

  /* ------------------------------- 阶段、卡片、联系方式 ------------------------------- */

  async function withSession<T>(
    userId: string,
    fn: (session: typeof builderSessions.$inferSelect, q: Tx) => Promise<T> | T,
  ) {
    return db.transaction(async (tx) => {
      const q = tx as unknown as Tx;
      const session = await ensureSession(q, userId, true);
      const out = await fn(session, q);
      await q
        .update(builderSessions)
        .set({
          stage: session.stage,
          cards: session.cards,
          contactOpened: session.contactOpened,
          eventId: session.eventId,
          updatedAt: clock(),
        })
        .where(eq(builderSessions.userId, userId));
      return out;
    });
  }

  async function addCard(userId: string, type: Card["type"], body: Record<string, unknown>) {
    return withSession(userId, (session) => pushCard(session, type, body));
  }

  /** 事实在草稿里，才能放进确认卡和预览卡 */
  async function factsDigest(userId: string, ids: string[]) {
    const draft = await loadDraft(db, userId);
    const missing = ids.filter((id) => !draft.rows.has(id));
    if (missing.length)
      throw new Error(
        `找不到这些草稿：${missing.join("、")}。先用 profile.get_context 看一下现有的 id。`,
      );
    return ids.map((id) => {
      const row = draft.rows.get(id)!;
      return { fact: id, block: row.blockType, text: row.text, quote: metaOf(row).quote };
    });
  }

  async function setStage(userId: string, input: { stage: ProfileStage; user_asked?: boolean }) {
    if (input.stage === "publish") {
      return {
        ok: false as const,
        error: "发布只能由本人在界面上点，不能由你切换。可以告诉对方页面右上角有发布按钮。",
      };
    }
    const pre = await prefetchLens(userId);
    return db.transaction(async (tx) => {
      const q = tx as unknown as Tx;
      const session = await ensureSession(q, userId, true);
      const { lens } = await lensFor(userId, session, pre);
      const draft = await loadDraft(q, userId);
      if (input.stage === "review" && !input.user_asked) {
        const missing = (await checklistFor(q, userId, draft, session, lens)).entries.filter(
          (e) => e.required && !e.done,
        );
        if (missing.length) {
          return {
            ok: false as const,
            refused: true,
            missing: missing.map((m) => `${m.label}：已有 ${m.count}，至少 ${m.min}`),
            error: "可以先补问；如果对方明确想先看稿，带上 user_asked:true 再切换。",
          };
        }
      }
      const from = session.stage;
      session.stage = input.stage;
      const shown: string[] = [];
      let pending: Array<{ id: string; block: string; text: string }> = [];
      const cards: Card[] = [];
      if (input.stage === "review") {
        // 看初稿是流程里固定的一步：整页预览和联系方式面板由界面自动放出，不靠模型记得
        cards.push(
          pushCard(session, "preview", {
            facts: [...draft.rows.keys()],
            variant: "page",
            caption: "整页初稿",
            auto: true,
          }),
        );
        shown.push("整页预览");
        if (!session.contactOpened) {
          session.contactOpened = true;
          cards.push(
            pushCard(session, "contact", {
              reason: "想让别人联系到你，可以在这里自己填，AI 看不到",
              auto: true,
            }),
          );
          shown.push("联系方式面板");
        }
        pending = [...draft.rows.values()]
          .filter((r) => r.status === "draft")
          .map((r) => ({ id: r.id, block: r.blockType, text: r.text }));
      }
      await q
        .update(builderSessions)
        .set({
          stage: session.stage,
          cards: session.cards,
          contactOpened: session.contactOpened,
          updatedAt: clock(),
        })
        .where(eq(builderSessions.userId, userId));
      const readiness =
        input.stage === "review" ? readinessOf([...draft.rows.values()], lens.lens) : undefined;
      const thin =
        input.stage === "review"
          ? thinNotes([...draft.rows.values()].filter((r) => r.status !== "withdrawn")).slice(0, 10)
          : [];
      return {
        ok: true as const,
        from,
        stage: input.stage,
        readiness,
        thin: thin.length ? thin : undefined,
        shown_automatically: shown.length ? shown : undefined,
        needs_confirm: pending.length ? pending : undefined,
        cards,
      };
    });
  }

  async function markContactOpened(userId: string) {
    await withSession(userId, (session) => {
      session.contactOpened = true;
    });
  }

  /* ------------------------------- 读 ------------------------------- */

  /**
   * 本人交过的资料（文件、链接）：状态和开头一段正文。
   * 对方交了简历，模型一开口就该知道里面写了什么，不用等他问到才去翻；联系方式在入库时已经换成占位符。
   */
  async function materialDigest(userId: string) {
    const rows = await db
      .select({
        id: materials.id,
        kind: materials.kind,
        status: materials.status,
        title: materials.title,
        url: materials.url,
      })
      .from(materials)
      .where(and(eq(materials.userId, userId), ne(materials.status, "withdrawn"), submittedForAI))
      .orderBy(desc(materials.createdAt))
      .limit(12);
    const out = [];
    for (const m of rows) {
      let excerpt: string | undefined;
      let chunks = 0;
      if (m.status === "ready") {
        const parts = await db
          .select({ text: materialChunks.text })
          .from(materialChunks)
          .where(eq(materialChunks.materialId, m.id))
          .orderBy(asc(materialChunks.seq));
        chunks = parts.length;
        excerpt = parts
          .slice(0, 2)
          .map((c) => c.text ?? "")
          .join("\n")
          .slice(0, 800);
      }
      out.push({
        id: m.id,
        kind: m.kind,
        title: m.title ?? m.url ?? undefined,
        url: m.url ?? undefined,
        status: m.status,
        chunks,
        excerpt,
      });
    }
    return out;
  }

  async function context(userId: string) {
    const session = await ensureSession(db, userId);
    const { event, lens } = await lensFor(userId, session);
    const draft = await loadDraft(db, userId);
    const [head] = await db
      .select()
      .from(profileHeads)
      .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
    return {
      event,
      lens_kind: lens.lens,
      lens,
      phase: checklistOf({
        lens,
        stage: session.stage,
        facts: [],
        contactOpened: false,
        hasPhoto: false,
      }).phase,
      checklist: await checklistFor(db, userId, draft, session, lens),
      returning_user: Boolean(head?.publishedPubNo),
      readiness: readinessOf([...draft.rows.values()], lens.lens),
      materials: await materialDigest(userId),
      stage: session.stage,
      stages: PROFILE_STAGES.map((s) => `${s.id}（${s.label}）`),
      draft: [...draft.rows.values()].map((r) => ({
        id: r.id,
        block: r.blockType,
        text: r.text,
        origin: metaOf(r).origin,
        ...(r.status === "confirmed" ? {} : { needs_confirm: true }),
      })),
    };
  }

  async function digest(userId: string, sections?: string[]): Promise<DraftDigest> {
    const draft = await loadDraft(db, userId);
    const view = (row: FactRow) => ({
      id: row.id as never,
      text: row.text,
      status: row.status as "draft" | "confirmed",
      audience: row.audience as Fact["audience"],
      event_scoped: row.eventId !== null,
      user_edited: metaOf(row).by === "user",
      rev: row.rev,
    });
    const nodes = draft.nodes.filter(
      (n) => !sections || sections.includes(n.type) || sections.includes(n.id),
    );
    const placed = new Set(draft.nodes.flatMap((n) => n.factIds));
    return {
      draft_version: draft.rev,
      template: draft.template,
      blocks: nodes.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        hidden: n.hidden,
        user_locked: n.userLocked,
        facts: n.factIds.flatMap((id) => (draft.rows.get(id) ? [view(draft.rows.get(id)!)] : [])),
      })),
      unplaced: [...draft.rows.values()].filter((r) => !placed.has(r.id)).map(view),
      user_changes: [],
    };
  }

  /** 给界面：草稿（本人视图）、阶段、清单、待确认、最近的卡片 */
  async function view(userId: string) {
    const pre = await prefetchLens(userId);
    return db.transaction(async (tx) => {
      const q = tx as unknown as Tx;
      const session = await ensureSession(q, userId, true);
      const { event, lens } = await lensFor(userId, session, pre);
      const draft = await loadDraft(q, userId);
      seedLayout(draft, lens);
      if (draft.layoutChanged) await save(q, userId, draft, session, lens, "system");
      const owner = await ownerOf(q, userId);
      const [head] = await q
        .select()
        .from(profileHeads)
        .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
      // 侧栏始终按通用清单计算，活动清单只影响本场的访谈提示。
      const progress = {
        stage: session.stage,
        facts: [...draft.rows.values()],
        contactOpened: session.contactOpened,
        hasPhoto: Boolean(owner.avatar),
      };
      const { done, total } = checklistOf({ ...progress, lens: defaultLens() });
      return {
        profile: assemble(owner, draft, lens, { publishedNo: head?.publishedPubNo ?? undefined }),
        draft_version: draft.rev,
        stage: session.stage,
        stages: PROFILE_STAGES.map((s) => ({ id: s.id, label: s.label })),
        profile_progress: { done, total },
        checklist: checklistOf({ ...progress, lens }),
        readiness: readinessOf([...draft.rows.values()], lens.lens),
        pending: [...draft.rows.values()]
          .filter((r) => r.status === "draft")
          .map((r) => ({ id: r.id, block: r.blockType, text: r.text, quote: metaOf(r).quote })),
        lens: lens.lens,
        event: event ? { id: event.id, title: event.title } : null,
        published_no: head?.publishedPubNo ?? null,
        cards: ((session.cards as Card[]) ?? []).slice(-12),
      };
    });
  }

  /* ------------------------------- 发布 ------------------------------- */

  async function publish(userId: string) {
    const pre = await prefetchLens(userId);
    return db.transaction(async (tx) => {
      const q = tx as unknown as Tx;
      const session = await ensureSession(q, userId, true);
      const draft = await loadDraft(q, userId);
      const confirmed = [...draft.rows.values()].filter((r) => r.status === "confirmed");
      if (!confirmed.some((r) => r.blockType === "cover")) {
        throw new AppError("validation_failed", "还没有确认过的封面（一句话定位），先聊一聊再发布");
      }
      const [last] = await q
        .select({ no: publications.pubNo })
        .from(publications)
        .where(and(eq(publications.userId, userId), eq(publications.scope, "global")))
        .orderBy(desc(publications.pubNo))
        .limit(1);
      const pubNo = (last?.no ?? 0) + 1;
      const at = clock();
      const { lens } = await lensFor(userId, session, pre);
      const page = assemble(
        await ownerOf(q, userId),
        {
          ...draft,
          rows: new Map(confirmed.map((r) => [r.id, r])),
        },
        lens,
      );
      await q.insert(publications).values({
        pageData: { ...page, meta: { publishedNo: pubNo, updatedAt: at.toISOString() } },
        userId,
        scope: "global",
        pubNo,
        layoutRev: draft.rev,
        factRevs: Object.fromEntries(confirmed.map((r) => [r.id, r.rev])),
        publishedAt: at,
      });
      await q
        .insert(profileHeads)
        .values({ userId, scope: "global", draftLayoutRev: draft.rev, publishedPubNo: pubNo })
        .onConflictDoUpdate({
          target: [profileHeads.userId, profileHeads.scope],
          set: { publishedPubNo: pubNo },
        });
      await q.insert(outbox).values({
        topic: "profile.published",
        key: userId,
        payload: { user_id: userId, scope: "global", pub_no: pubNo },
      });
      // “允许用于推荐”默认开启（03 第 162 行）：从没有过推荐授权记录的人，发布时记一条同意；
      // 本人关过（有撤销记录）就不再替他打开。之后本人随时可以在面板里关，关了立即生效。
      const [recorded] = await q
        .select({ purpose: consents.purpose })
        .from(consents)
        .where(and(eq(consents.userId, userId), eq(consents.purpose, "match")))
        .limit(1);
      if (!recorded) {
        await q
          .insert(consents)
          .values({ userId, purpose: "match", policyVersion: "default-on-publish", grantedAt: at });
      }
      session.stage = "publish";
      await q
        .update(builderSessions)
        .set({ stage: "publish", updatedAt: at })
        .where(eq(builderSessions.userId, userId));
      return { pub_no: pubNo, published_at: at.toISOString() };
    });
  }

  /** 已发布的版本（冻结的事实修订 + 冻结的版式），本人视图；给别人看要再过 filterProfile */
  async function published(userId: string): Promise<ProfileData | null> {
    const [head] = await db
      .select()
      .from(profileHeads)
      .where(and(eq(profileHeads.userId, userId), eq(profileHeads.scope, "global")));
    if (!head?.publishedPubNo) return null;
    const [pub] = await db
      .select()
      .from(publications)
      .where(
        and(
          eq(publications.userId, userId),
          eq(publications.scope, "global"),
          eq(publications.pubNo, head.publishedPubNo),
        ),
      );
    if (!pub) return null;
    const revs = pub.factRevs as Record<string, number>;
    const current = new Map(
      (await db.select().from(factsTable).where(eq(factsTable.userId, userId))).map((r) => [
        r.id,
        r,
      ]),
    );
    // 内容和版式冻结。撤回、收紧可见范围立即生效，放宽则需重新发布。
    if (pub.pageData) {
      const page = ProfileData.parse(pub.pageData);
      const facts = page.facts.flatMap((fact) => {
        const row = current.get(fact.id);
        if (!row || row.status === "withdrawn") return [];
        return [{ ...fact, audience: stricter(fact.audience, row.audience) }];
      });
      const ids = new Set(facts.map((f) => f.id));
      const blocks = page.layout.blocks.map((node) => ({
        ...node,
        factIds: node.factIds.filter((id) => ids.has(id)),
      }));
      return {
        ...page,
        owner: await ownerOf(db, userId),
        facts,
        layout: { ...page.layout, blocks },
      };
    }
    // 兼容尚未存储页面的历史发布记录。
    const [layout] = await db
      .select()
      .from(layouts)
      .where(
        and(
          eq(layouts.userId, userId),
          eq(layouts.scope, "global"),
          eq(layouts.rev, pub.layoutRev),
        ),
      );
    const revisions = await db
      .select()
      .from(factRevisions)
      .where(inArray(factRevisions.factId, Object.keys(revs)));
    const items: Fact[] = [];
    for (const [id, rev] of Object.entries(revs)) {
      const row = current.get(id);
      // 撤回立即生效：发布之后撤回的事实不再出现
      if (!row || row.status === "withdrawn") continue;
      const frozen = revisions.find((r) => r.factId === id && r.rev === rev);
      const fact = toFact({
        ...row,
        text: frozen?.text ?? row.text,
        data: frozen?.data ?? row.data,
        audience: stricter(frozen?.audience ?? row.audience, row.audience),
        aiUse: frozen?.aiUse ?? row.aiUse,
        status: "confirmed",
      });
      if (getBlock(fact.block)?.item?.safeParse(fact.data).success) items.push(fact);
    }
    const ids = new Set(items.map((f) => f.id));
    const owner = await ownerOf(db, userId);
    const session = await ensureSession(db, userId);
    const { lens } = await lensFor(userId, session);
    return ProfileData.parse({
      schemaVersion: 2,
      owner,
      scope: "global",
      lens: lens.lens,
      layout: {
        template: layout?.template ?? "manual",
        theme: layout?.theme ?? { ...THEME },
        blocks: ((layout?.tree as LayoutNode[]) ?? []).map((n) => ({
          ...n,
          factIds: n.factIds.filter((id) => ids.has(id)),
        })),
      },
      facts: items,
      meta: { publishedNo: pub.pubNo, updatedAt: pub.publishedAt.toISOString() },
    });
  }

  /** 本人在这场对话里发过的话（已去掉联系方式）和最近一次发话时间，核对 quote 和确认用 */
  function conversationReader(conversationId: string) {
    return {
      async userTexts() {
        const rows = await db
          .select({ content: messages.content })
          .from(messages)
          .where(and(eq(messages.conversationId, conversationId), eq(messages.role, "user")));
        return rows.map((r) => r.content ?? "");
      },
      async latestUserAt() {
        const [row] = await db
          .select({ at: messages.createdAt })
          .from(messages)
          .where(and(eq(messages.conversationId, conversationId), eq(messages.role, "user")))
          .orderBy(desc(messages.seq))
          .limit(1);
        return row?.at ?? null;
      },
      async eventId() {
        const [row] = await db
          .select({ eventId: conversations.eventId })
          .from(conversations)
          .where(eq(conversations.id, conversationId));
        return row?.eventId ?? null;
      },
    };
  }

  /** 发卡之前先确认每个选项的 writes 写得进页面，免得本人点了才发现写不进去 */
  function validateWrites(
    questions: Array<{
      options: Array<{
        label: string;
        writes?: { block: string; value: Record<string, unknown>; text: string };
      }>;
    }>,
  ) {
    for (const q of questions) {
      for (const o of q.options) {
        if (!o.writes) continue;
        try {
          validateItem(o.writes.block, o.writes.value, o.writes.text);
        } catch (error) {
          if (error instanceof OpError)
            throw new Error(`选项「${o.label}」的 writes 写不进页面：${error.message}`);
          throw error;
        }
      }
    }
  }

  /** 把活动绑到这位用户的访谈上（决定镜头） */
  async function bindEvent(userId: string, eventId: string | null) {
    await withSession(userId, (session) => {
      session.eventId = eventId;
    });
  }

  return {
    propose,
    pick,
    confirm,
    reject,
    userEdit,
    addCard,
    factsDigest,
    setStage,
    markContactOpened,
    context,
    digest,
    view,
    publish,
    published,
    bindEvent,
    validateWrites,
    conversationReader,
    stageIndex,
  };
}
export type ProfileService = ReturnType<typeof createProfileService>;
