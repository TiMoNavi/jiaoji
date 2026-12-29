"use client";

/** 公开大屏只显示二维码和人数。打开工作台后停止刷新二维码，再按授权加载名单。 */
import type { OwnedEvent, PhaseSchedule } from "@jiaoji/schema";
import { useSearchParams } from "next/navigation";
import { useState, useRef } from "react";
import { useActivities } from "./activity-api";
import type { Checkin, Tasks } from "./activity-types";
import { sessionInfo } from "./manage/checkin";
import { signedCount } from "./modules/checkin/view";
import { Feedback, useNow, useRead, useWrite } from "./manage/commands";
import { StaffDesk } from "./manage/desk";
import { RotatingQr } from "./manage/qr";
import { inviteCode, validId } from "./manage/routes";
import "./manage/forms.css";
import "./checkin.css";

type Screen = { eventId: string; activityId: string };

export function CheckinScreen({ eventId, activityId }: Screen) {
  if (!validId(eventId) || !validId(activityId))
    return <p role="alert">链接不完整，请从活动主页重新打开。</p>;
  return <ScreenContent key={eventId + activityId} eventId={eventId} activityId={activityId} />;
}

function useScreen(eventId: string, activityId: string) {
  const query = useSearchParams();
  const list = useActivities(eventId, 5_000);
  const manager = list.role === "organizer";
  const details = useRead<OwnedEvent>(
    list.items && manager && !list.error ? `/events/${eventId}` : null,
  );
  const code = manager ? details.value?.code : inviteCode(query.get("code"));
  const activity = list.items?.find((item) => item.id === activityId);
  const [desk, setDesk] = useState(false);
  const error = list.error || details.error;
  const retry = () => {
    void list.load();
    if (manager) details.retry();
  };
  const back = manager ? `/organizer/${eventId}` : code ? `/e/${code}` : "/events";
  const projector = useProjector();
  return {
    list,
    activity,
    manager,
    details,
    desk,
    setDesk,
    error,
    retry,
    code,
    back,
    eventId,
    projector,
  };
}

type State = ReturnType<typeof useScreen>;

function ScreenContent({ eventId, activityId }: Screen) {
  const screen = useScreen(eventId, activityId);
  const { error, retry, manager, back, list } = screen;
  return (
    <section className="act-screen ec-screen">
      <Projector screen={screen} />
      {!screen.projector.active && (
        <>
          {error ? (
            <div role="alert">
              <p>{error}</p>
              <button type="button" className="ev-ghost" onClick={retry}>
                重新加载
              </button>
            </div>
          ) : !list.items ? (
            <p role="status">正在核对现场权限…</p>
          ) : !list.onsite ? (
            <p role="alert">需要本场工作人员权限，请联系主办方。</p>
          ) : (
            <ScreenMode screen={screen} />
          )}
          <a className="ev-ghost ec-back" href={back}>
            {manager ? "返回管理页" : "返回活动"}
          </a>
        </>
      )}
    </section>
  );
}

function ScreenMode({ screen }: { screen: State }) {
  const { activity, desk, setDesk, eventId, manager, list, details } = screen;
  if (activity?.kind !== "checkin" && activity?.kind !== "tasks")
    return <p role="alert">未找到对应的签到或打卡板块。</p>;
  if (manager && !details.value) return <p role="status">正在查看活动状态…</p>;
  if (details.value?.status === "draft")
    return <p role="status">活动还未发布。请回到管理页完成发布。</p>;
  if (desk)
    return (
      <DeskPage
        eventId={eventId}
        activity={activity}
        manager={manager}
        refresh={list.load}
        close={() => setDesk(false)}
      />
    );
  return (
    <>
      {activity.kind === "checkin" ? (
        <Projection screen={screen} activity={activity} />
      ) : (
        <div>
          <h1>{activity.title}</h1>
          <p>确认成员已完成的任务，或撤销误记的打卡。</p>
        </div>
      )}
      <ScreenActions screen={screen} />
    </>
  );
}

function Projection({ screen, activity }: { screen: State; activity: Checkin }) {
  const { code, list, eventId, details } = screen;
  const end = details.value?.info.ends_at;
  const now = useNow();
  const ended = !!end && Date.parse(end) <= now;
  const schedules = list.items?.filter((item) => item.kind === "schedule") ?? [];
  const { label, reason } = sessionInfo(activity, schedules);
  const schedule = schedules.find((item) => item.id === activity.links.sessions);
  const revision = [activity.version, schedule?.version, code].join("-");
  return (
    <div className="ec-projection">
      <div className="ec-heading">
        <small>{details.value?.info.title || "活动现场"}</small>
        <h1>{activity.title}</h1>
        <p>{label}</p>
        <p className="act-count">
          <b>{signedCount(activity)}</b> / {activity.data.expected ?? 0} 人已签到
        </p>
      </div>
      {ended ? (
        <p role="status">活动已结束，扫码签到已关闭。</p>
      ) : !activity.open ? (
        <p role="status">签到已经关闭。</p>
      ) : reason ? (
        <p role="status">{reason}</p>
      ) : (
        <RotatingQr key={revision} eventId={eventId} activityId={activity.id} code={code ?? ""} />
      )}
    </div>
  );
}

type DeskProps = {
  eventId: string;
  activity: Checkin | Tasks;
  manager: boolean;
  refresh: () => Promise<unknown>;
  close: () => void;
};

function DeskPage({ eventId, activity, manager, refresh, close }: DeskProps) {
  const phases = useRead<PhaseSchedule>(`/events/${eventId}/phases`, 15_000);
  const write = useWrite(refresh);
  const plan = phases.value;
  const clock = useDeskClock(plan);
  return (
    <div className="event-control ec-desk ec-stack">
      <div className="ec-heading">
        <h1>{activity.title}</h1>
        <button type="button" className="ev-ghost" disabled={write.busy} onClick={close}>
          收起工作台
        </button>
      </div>
      {phases.error ? (
        <p role="alert">
          {phases.error}{" "}
          <button type="button" className="ap-link" onClick={phases.retry}>
            重新加载
          </button>
        </p>
      ) : !plan ? (
        <p role="status">正在核对场次…</p>
      ) : (
        <StaffDesk
          eventId={eventId}
          activity={activity}
          clock={clock}
          manager={manager}
          busy={write.busy}
          run={write.run}
        />
      )}
      <Feedback write={write} />
    </div>
  );
}

function useDeskClock(plan?: PhaseSchedule) {
  const now = useNow();
  const clock = {
    now,
    zone: plan?.time_zone ?? "Asia/Shanghai",
    draft: false,
    ended: !!plan?.ended,
  };
  return clock;
}

function useProjector() {
  const dialog = useRef<HTMLDialogElement>(null);
  const launch = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState("");
  function show() {
    try {
      if (!dialog.current?.showModal) throw new Error();
      dialog.current.showModal();
      setError("");
      setActive(true);
    } catch {
      setError("当前浏览器不能单独投屏，请用电脑浏览器打开签到大屏。");
    }
  }
  function reset() {
    setActive(false);
    requestAnimationFrame(() => launch.current?.focus());
  }
  return { dialog, launch, active, show, error, reset };
}

function ScreenActions({ screen }: { screen: State }) {
  const { activity, projector, setDesk } = screen;
  return (
    <div className="ec-work">
      {activity?.kind === "checkin" && (
        <button
          type="button"
          className="ev-primary"
          ref={projector.launch}
          onClick={projector.show}
        >
          仅投签到画面
        </button>
      )}
      {projector.error && <p role="alert">{projector.error}</p>}
      <small>工作台会显示成员姓名，请先停止投屏。</small>
      <button className="ev-ghost" type="button" onClick={() => setDesk(true)}>
        打开工作人员工作台
      </button>
    </div>
  );
}

/** 即使断网或被撤权，也留在投影层，避免自动露出工作台的账户与侧栏。 */
function Projector({ screen }: { screen: State }) {
  const { projector, activity, list, error, manager, details } = screen;
  const allowed = list.onsite && !error && (!manager || details.value?.status === "published");
  return (
    <dialog
      className="ec-projector"
      aria-label="签到投影"
      ref={projector.dialog}
      onClose={projector.reset}
    >
      {projector.active &&
        (allowed && activity?.kind === "checkin" ? (
          <Projection screen={screen} activity={activity} />
        ) : (
          <p role="status">签到投影已暂停，请联系现场工作人员。</p>
        ))}
      <button type="button" className="ev-ghost" onClick={() => projector.dialog.current?.close()}>
        退出投影
      </button>
    </dialog>
  );
}
