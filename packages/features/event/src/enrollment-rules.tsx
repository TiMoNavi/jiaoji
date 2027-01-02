import { JOIN_POLICIES, joinOptions, type JoinPolicy, type OwnedEvent } from "@jiaoji/schema";
import type { RosterState } from "./roster-data";

export const directNotice = "名单直通免审核，不受名额、暂停普通报名和报名截止限制，可能超额。";

export const prefillNotice = "本人确认后只填资料，仍按普通方式报名，不自动授予任何职责。";

export type EnrollmentSource = {
  event: OwnedEvent | null;
  roster?: Pick<RosterState, "overview" | "busy" | "error">;
};

export function rosterBlockers(event: OwnedEvent) {
  if (event.status !== "published" || event.join_policy === "roster") return "";
  return [
    event.pending_count && event.pending_count + " 份待审核申请",
    event.waitlisted_count && event.waitlisted_count + " 位候补",
  ]
    .filter(Boolean)
    .join("和");
}

/** 草稿可以先选仅名单，再导入。已发布活动改规则时必须已经能核验。 */
export function rosterProblem({ event, roster }: EnrollmentSource, publishing: boolean) {
  if (!event) return publishing ? "请先保存草稿，再导入名单并选择核验方式。" : "";
  const blockers = rosterBlockers(event);
  if (blockers) return "请先处理 " + blockers + "，再切换到“只限名单”。";
  if (roster?.busy) return "请等名单保存完成。";
  if (!roster?.overview) {
    return roster?.error ? "请先重试读取名单，再选择“只限名单”。" : "正在读取名单…";
  }
  const { admits, total, methods } = roster.overview;
  if (admits === false) return "目前只填资料。请先把名单用途改为直接入场。";
  if (publishing && (!total || !methods.length)) {
    return "选择“只限名单”后，请先导入有效名单，并选择可用的核验方式。";
  }
  return "";
}

export function PolicyOptions({ blocked }: { blocked: string }) {
  return JOIN_POLICIES.map((value) => (
    <option key={value} value={value} disabled={value === "roster" && !!blocked}>
      {joinOptions[value].label}
    </option>
  ));
}

export function AdmissionPreview({ policy, admits }: { policy: JoinPolicy; admits: boolean }) {
  const ordinary = {
    open: "开放报名时，有名额就能报名。满员后，已开启候补的活动可以排队。",
    approval: "审核通过时有名额就能入场。满员后，已开启候补的活动可以排队。",
    roster: "请先核验名单。没有核验方式时请联系主办方。",
  };
  return (
    <>
      <p className="ap-hint">{admits ? directNotice : prefillNotice}</p>
      <details className="ap-more">
        <summary>预览入场</summary>
        <p>普通申请 · {ordinary[policy]}</p>
        <p>已核验 · {admits ? "名单直通可直接入场。" : prefillNotice}</p>
        <p>已移出 · 不能自行重新报名，名单核验也不能恢复资格。</p>
        <p className="ap-hint">活动未发布或已结束时，两种方式都不能入场。</p>
      </details>
    </>
  );
}
