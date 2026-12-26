/**
 * 权限判定（08 第 1、3 节；07 第 1 节；D74）。所有读取都必须经过这里。
 *
 * 两条独立的轴：
 * - canSee：人能看到（受众）；
 * - usableFor：AI 能用（用途）。
 * 推荐理由能引用的事实 = canSee(读者) && usableFor("match_cite")。
 *
 * 00 实现了基础规则，21 负责补齐（发布冻结、活动成员校验、RLS 对照等），并扩展权限矩阵测试。
 */
import type { AiUse, Fact, ProfileData, Viewer, ProfileFact } from "@jiaoji/schema";
import { AUDIENCE_RANK, getBlock, ImageRef } from "@jiaoji/schema";

/** 判定所需的事实字段 */
export type PolicyFact = Pick<Fact, "audience" | "aiUse" | "eventId" | "status">;

export interface ViewContext {
  /**
   * 访问者与主人是否同为 viewer.eventId 这场活动的有效成员。
   * 由调用方经 EventRead 校验后传入；未校验时一律视为 false。
   */
  sharedEvent: boolean;
}

export interface UseContext {
  /** 主人是否允许“用于推荐”（consents.purpose = match 且未撤回） */
  matchConsent: boolean;
  /** 当前的活动上下文；带活动范围的事实只在这场活动中可用 */
  eventId?: string | null;
}

/** 访问者身份能看到的最高受众等级 */
const VIEWER_MAX_RANK: Record<Viewer["kind"], number> = {
  anyone: AUDIENCE_RANK.public,
  member: AUDIENCE_RANK.members,
  event: AUDIENCE_RANK.event,
  connected: AUDIENCE_RANK.connected,
  owner: AUDIENCE_RANK.owner,
};

/** 人能看到：页面渲染、分享卡、对其他模块的展示 */
export function canSee(viewer: Viewer, ctx: ViewContext, fact: PolicyFact): boolean {
  if (viewer.kind === "owner") return true;
  // 只有已确认的事实对外可见；撤回立即生效
  if (fact.status !== "confirmed") return false;
  if (fact.audience === "event" && (!ctx.sharedEvent || !viewer.eventId)) return false;

  // 带活动范围的事实：只在该活动的上下文中可见
  if (fact.eventId) {
    if (viewer.eventId !== fact.eventId || !ctx.sharedEvent) return false;
    if (VIEWER_MAX_RANK[viewer.kind] < AUDIENCE_RANK.event) return false;
  }

  let maxRank = VIEWER_MAX_RANK[viewer.kind];
  // event 身份必须“通过这场活动的入口访问”并且确实同场，否则降为 member
  if (viewer.kind === "event" && (!viewer.eventId || !ctx.sharedEvent)) {
    maxRank = AUDIENCE_RANK.members;
  }
  // 交换过联系方式也不能代替上面的同场核验。
  return AUDIENCE_RANK[fact.audience] <= maxRank;
}

/** AI 能用：build（本人的画像助手）、match_rank、match_cite */
export function usableFor(purpose: AiUse, fact: PolicyFact, ctx: UseContext): boolean {
  if (fact.status === "withdrawn") return false;
  if (!fact.aiUse.includes(purpose)) return false;
  if (purpose === "build") return true;

  // 关闭“允许用于推荐”后，所有 match_* 立即失效
  if (!ctx.matchConsent) return false;
  // 推荐只用已确认的事实
  if (fact.status !== "confirmed") return false;
  // 带活动范围的事实只在该活动中可用
  if (fact.eventId && fact.eventId !== ctx.eventId) return false;
  return true;
}

/** 推荐理由能否引用：读者能看到，且允许引用 */
export function canCite(
  reader: Viewer,
  viewCtx: ViewContext,
  fact: PolicyFact,
  useCtx: UseContext,
): boolean {
  return canSee(reader, viewCtx, fact) && usableFor("match_cite", fact, useCtx);
}

/**
 * 按访问者裁剪 profileData：去掉看不到的事实，同时从版式中去掉引用；
 * 过滤后为空的积木整个隐藏（不挂事实的积木，如 contact，保留）；本人隐藏的栏目对访客也隐藏。
 */
function visibleFacts(profile: ProfileData, viewer: Viewer, ctx: ViewContext): ProfileData {
  if (viewer.kind === "owner") {
    return { ...profile, meta: { ...profile.meta, view: "owner" } };
  }
  const visible = profile.facts.filter((f) => canSee(viewer, ctx, f));
  const ids = new Set(visible.map((f) => f.id));
  const blocks = profile.layout.blocks
    .filter((b) => !b.hidden)
    .map((b) => ({ ...b, factIds: b.factIds.filter((id) => ids.has(id)) }))
    .filter((b) => b.factIds.length > 0 || getBlock(b.type)?.cardinality === "none");
  const displayed = new Set(blocks.flatMap((block) => block.factIds));
  return {
    ...profile,
    facts: visible
      .filter((fact) => displayed.has(fact.id))
      .map((fact) => ({ ...fact, source: { kind: "withheld" } })),
    layout: { ...profile.layout, blocks },
    meta: { ...profile.meta, view: viewer.kind },
  };
}

function personalMedia(value: unknown) {
  const image = ImageRef.safeParse(value);
  if (!image.success) return false;
  const { mediaId, src } = image.data;
  return src?.startsWith("/api/me/") || Boolean(mediaId && !src?.startsWith("/api/profiles/"));
}

/** 兼容还在按本人页面二次裁剪的调用方，不转发本人专用的地址或私有依据。 */
export function filterProfile(profile: ProfileData, viewer: Viewer, ctx: ViewContext): ProfileData {
  if (viewer.kind === "owner") return visibleFacts(profile, viewer, ctx);
  const portrait = profile.facts.find(isPortrait);
  const privateAvatar =
    personalMedia(profile.owner.avatar) || (portrait && !canSee(viewer, ctx, portrait));
  const owner = privateAvatar ? { ...profile.owner, avatar: undefined } : profile.owner;
  const facts = profile.facts.flatMap((fact) => {
    if (isPortrait(fact)) return [];
    if (!personalMedia(fact.data.image)) return [fact];
    if (fact.block === "gallery") return [];
    const data = { ...fact.data };
    delete data.image;
    return [{ ...fact, data }];
  });
  return stripPrivateReferences(visibleFacts({ ...profile, owner, facts }, viewer, ctx));
}

export function isProfileFact(fact: Pick<ProfileFact, "role" | "block">) {
  return fact.role !== "seek" && fact.block !== "seeking" && fact.block !== "contact";
}

export function isPortrait(fact: Pick<ProfileFact, "role" | "block">) {
  return fact.block === "gallery" && fact.role === "none";
}

function stripPrivateReferences(profile: ProfileData) {
  const ids = new Set(profile.facts.map((f) => f.id));
  const facts = profile.facts.map((f) => {
    if (!Array.isArray(f.data.backedBy)) return f;
    const backedBy = f.data.backedBy.filter((id) => typeof id === "string" && ids.has(id));
    return { ...f, data: { ...f.data, backedBy } };
  });
  return { ...profile, facts };
}

/** 画像的实际发布、预览、导出和推荐详情共用；历史样例中的本场需要不可再显示。 */
export function profileForReader(
  profile: ProfileData,
  viewer: Viewer,
  ctx: ViewContext,
  withoutContact = false,
): ProfileData {
  const portrait = profile.facts.find(isPortrait);
  const image =
    portrait && canSee(viewer, ctx, portrait) ? ImageRef.safeParse(portrait.data.image) : null;
  const owner = portrait
    ? { ...profile.owner, avatar: image?.success ? image.data : undefined }
    : profile.owner;
  const facts = profile.facts.filter(
    (f) => isProfileFact(f) && (viewer.kind === "owner" || !isPortrait(f)),
  );
  const ids = new Set(facts.map((f) => f.id));
  const blocks = profile.layout.blocks
    .filter((block) => block.type !== "seeking" && !(withoutContact && block.type === "contact"))
    .map((block) => ({ ...block, factIds: block.factIds.filter((id) => ids.has(id)) }));
  const safe = { ...profile, owner, facts, layout: { ...profile.layout, blocks } };
  return stripPrivateReferences(visibleFacts(safe, viewer, ctx));
}

/**
 * 活动里谁能做什么（18 第 4 节）。各服务只问“能不能做这件事”，不自己比较身份。
 * - own：删除、结束、复制活动，任免管理员。只有创建者；
 * - manage：改活动、管板块、审批、看名单、设其他职责。创建者和管理员；
 * - onsite：现场补签、确认任务。以上的人加工作人员。
 */
export type EventPermission = "own" | "manage" | "onsite";

export interface EventStanding {
  role: string;
  duties?: readonly string[] | null;
}

export function canInEvent(who: EventStanding, permission: EventPermission): boolean {
  if (who.role === "organizer") return true;
  if (who.role !== "member" || permission === "own") return false;
  const duties = who.duties ?? [];
  if (duties.includes("admin")) return true;
  return permission === "onsite" && duties.includes("staff");
}

/** 对外的身份：能管理活动的人按主办方对待 */
export function eventRoleOf(who: EventStanding): "organizer" | "member" {
  return canInEvent(who, "manage") ? "organizer" : "member";
}

/** 带着成员记录判断权限。创建者之外的人必须还在场 */
export function memberCan(
  member: (EventStanding & { state: string }) | null | undefined,
  permission: EventPermission,
): boolean {
  if (!member) return false;
  if (member.role === "organizer") return true;
  return member.state === "active" && canInEvent(member, permission);
}

/** 现在能不能报名：到达结束或报名截止时间算 closed，主办方暂停算 paused */
export function registrationState(
  event: { ends_at: string | null; join_deadline: string | null; registration_paused: boolean },
  now: Date,
): "open" | "paused" | "closed" {
  const reached = (value: string | null) => value !== null && Date.parse(value) <= now.getTime();
  if (reached(event.ends_at) || reached(event.join_deadline)) return "closed";
  return event.registration_paused ? "paused" : "open";
}
