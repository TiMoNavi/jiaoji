import type { RosterApplication, RosterEntry } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import type { RosterState } from "./roster-data";

type ReviewProps = { roster: RosterState; application: RosterApplication };

function review({ roster, application }: ReviewProps, decision: "approve" | "reject") {
  return roster.run(() =>
    api(
      `${roster.base}/entries/${application.id}/${decision}`,
      "POST",
      undefined,
      AbortSignal.timeout(15000),
    ),
  );
}

function verificationStatus(verified: boolean | undefined, ended: boolean) {
  // 本人交卷后可能尚未确认入场，名单只知道这次核验还没有完成认领。
  if (verified) return ended ? "已核验，未完成认领" : "已核验，待本人补答或确认入场";
  return ended ? "未核对" : "待核对";
}

export function awaitingStatus({ applications }: RosterEntry, ended: boolean) {
  const verified = applications?.some((item) => item.verified_pending_form);
  const status = verificationStatus(verified, ended);
  if (!verified || applications.length === 1) return status;
  const others = applications.filter((item) => !item.verified_pending_form).length;
  return `${status}，另有 ${others} 份${verificationStatus(false, ended)}`;
}

type ApplicationProps = ReviewProps & { ended: boolean; hasVerified: boolean };

function ReviewApplication({ roster, application, ended, hasVerified }: ApplicationProps) {
  const { claimant, submitted_at, reference } = application;
  const canConfirm = !ended && roster.overview?.methods.includes("student");
  const verified = application.verified_pending_form;
  const rejectLabel = verified ? "拒绝并撤销核验" : hasVerified ? "拒绝申请" : "不是";
  const decisions = hasVerified ? (["reject"] as const) : (["approve", "reject"] as const);
  return (
    <div className="act-row" role="group" aria-label={`${claimant}，核对号 ${reference}`}>
      <p className="act-hint">
        {hasVerified && (
          <strong data-verified={verified}>{verificationStatus(verified, ended)}</strong>
        )}
        <b>{claimant}</b>
        {" · "}
        <time dateTime={submitted_at}>
          {new Date(submitted_at).toLocaleString("zh-CN", { hour12: false })}
        </time>
        {" · 核对号 "}
        <b>{reference}</b>
      </p>
      {decisions.map((decision) => (
        <button
          key={decision}
          type="button"
          className="ap-link"
          disabled={roster.busy || !!roster.readError || (decision === "approve" && !canConfirm)}
          onClick={() => void review({ roster, application }, decision)}
        >
          {decision === "approve" ? "是本人" : rejectLabel}
        </button>
      ))}
    </div>
  );
}

function reviewHint({ overview }: RosterState, ended: boolean, hasVerified: boolean) {
  if (ended) return "活动已结束，不能再确认身份。仍可拒绝不符的申请。";
  if (hasVerified) return "这一行不能再确认其他人。撤销核验后，该申请人不能再用这行名单预填资料。";
  if (!overview?.methods.includes("student")) {
    return "已关闭“只用学号”，现在只能拒绝申请。要确认本人，请重新导入名单并开启该方式。";
  }
  return overview.admits
    ? "确认身份后，请本人在核验页查看进度、补齐必答题再入场。最多授予嘉宾职责。"
    : "确认后只填资料，不会自动入场或授予职责。";
}

type PendingProps = { roster: RosterState; entry: RosterEntry; ended: boolean };

export function RosterApplications({ roster, entry, ended }: PendingProps) {
  if (entry.status !== "awaiting") return null;
  const { applications } = entry;
  // 旧版只给名单行号，同一行有多份申请时，不能拿它代替申请编号。
  if (!applications?.length || applications.some(({ id }) => !id || id === entry.id)) {
    return (
      <p className="act-hint">
        缺少申请编号，暂时不能处理。请刷新名单后再核对。
        <button
          type="button"
          className="ap-link"
          disabled={roster.busy}
          onClick={() => void roster.retry()}
        >
          刷新名单
        </button>
      </p>
    );
  }
  const hasVerified = applications.some((item) => item.verified_pending_form);
  return (
    <>
      <p className="act-hint">
        {!hasVerified && !ended && "请与本人当面核对身份。同一行只能确认一人。"}
        核对号只用于区分申请，不能当作入场凭据。
        {reviewHint(roster, ended, hasVerified)}
      </p>
      {applications.map((application) => (
        <ReviewApplication key={application.id} {...{ application, roster, ended, hasVerified }} />
      ))}
    </>
  );
}
