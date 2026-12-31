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

function ReviewApplication({ roster, application, ended }: ReviewProps & { ended: boolean }) {
  const { claimant, submitted_at, reference } = application;
  const canConfirm = !ended && roster.overview?.methods.includes("student");
  return (
    <div className="act-row" role="group" aria-label={`${claimant}，核对号 ${reference}`}>
      <p className="act-hint">
        <b>{claimant}</b>
        {" · "}
        <time dateTime={submitted_at}>
          {new Date(submitted_at).toLocaleString("zh-CN", { hour12: false })}
        </time>
        {" · 核对号 "}
        <b>{reference}</b>
      </p>
      {(["approve", "reject"] as const).map((decision) => (
        <button
          key={decision}
          type="button"
          className="ap-link"
          disabled={roster.busy || !!roster.readError || (decision === "approve" && !canConfirm)}
          onClick={() => void review({ roster, application }, decision)}
        >
          {decision === "approve" ? "是本人" : "不是"}
        </button>
      ))}
    </div>
  );
}

function reviewHint({ overview }: RosterState, ended: boolean) {
  if (ended) return "活动已结束，不能再确认身份。仍可拒绝不符的申请。";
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
  return (
    <>
      <p className="act-hint">
        请与本人当面核对身份。核对号只用于区分申请，不能当作入场凭据。
        {reviewHint(roster, ended)}
        {!ended && "同一行只能确认一人。"}
      </p>
      {applications.map((application) => (
        <ReviewApplication key={application.id} {...{ application, roster, ended }} />
      ))}
    </>
  );
}
