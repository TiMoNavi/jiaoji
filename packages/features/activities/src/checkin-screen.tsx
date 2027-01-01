"use client";

/** 公开大屏只显示二维码和人数。打开工作台后停止刷新二维码，再按授权加载名单。 */
import { CloudState, PropIcon, blockProp } from "@jiaoji/web-kit/sky";
import { artworkFor, type ActivityView, type OwnedEvent, type PhaseSchedule } from "@jiaoji/schema";
import { useSearchParams } from "next/navigation";
import { useState, useRef } from "react";
import { useActivities } from "./activity-api";
import { Projection, projectsAttendance } from "./modules/checkin/projection";
import { deskFor } from "./manage/model";
import { Feedback, useNow, useRead, useWrite } from "./manage/commands";
import { StaffDesk } from "./manage/desk";
import { inviteCode, validId } from "./manage/routes";
import "./manage/forms.css";
import "./checkin.css";

type Screen = { eventId: string; activityId: string };

export function CheckinScreen({ eventId, activityId }: Screen) {
  if (!validId(eventId) || !validId(activityId))
    return (
      <CloudState role="alert" pose="find">
        链接不完整，请从活动主页重新打开。
      </CloudState>
    );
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
            <CloudState role="alert" pose="find">
              <p>{error}</p>
              <button type="button" className="ev-ghost" onClick={retry}>
                重新加载
              </button>
            </CloudState>
          ) : !list.items ? (
            <CloudState role="status">正在核对现场权限…</CloudState>
          ) : !list.onsite ? (
            <CloudState role="alert" pose="find">
              需要本场工作人员权限，请联系主办方。
            </CloudState>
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
  if (!activity || !deskFor(activity.kind))
    return (
      <CloudState role="alert" pose="find">
        未找到对应的签到或打卡板块。
      </CloudState>
    );
  if (manager && !details.value) return <CloudState role="status">正在查看活动状态…</CloudState>;
  if (details.value?.status === "draft")
    return <CloudState role="status">活动还未发布。请回到管理页完成发布。</CloudState>;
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
      {projection(screen) ?? (
        <div className="ec-desk-entry">
          <PropIcon name={blockProp(activity.kind)} className="sky-float" />
          <h1>{activity.title}</h1>
          <p>确认成员已完成的任务，或撤销误记的打卡。</p>
        </div>
      )}
      <ScreenActions screen={screen} />
    </>
  );
}

function projection(screen: State) {
  const { eventId, code, details, activity, list } = screen;
  if (!projectsAttendance(activity)) return null;
  return (
    <Projection
      eventId={eventId}
      code={code}
      title={details.value?.info.title}
      art={
        screen.manager && details.value
          ? (details.value.settings?.artwork ?? artworkFor(details.value.template_id))
          : undefined
      }
      end={details.value?.info.ends_at}
      activity={activity}
      items={list.items ?? []}
    />
  );
}

type DeskProps = {
  eventId: string;
  activity: ActivityView;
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
        <CloudState role="status">正在核对场次…</CloudState>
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
      {projectsAttendance(activity) && (
        <button
          type="button"
          className="ev-primary"
          ref={projector.launch}
          onClick={projector.show}
        >
          仅投签到画面
        </button>
      )}
      {projector.error && (
        <CloudState role="alert" pose="find">
          {projector.error}
        </CloudState>
      )}
      <small>工作台会显示成员姓名，请先停止投屏。</small>
      <button className="ev-ghost" type="button" onClick={() => setDesk(true)}>
        打开工作人员工作台
      </button>
    </div>
  );
}

/** 即使断网或被撤权，也留在投影层，避免自动露出工作台的账户与侧栏。 */
function Projector({ screen }: { screen: State }) {
  const { projector, list, error, manager, details } = screen;
  const allowed = list.onsite && !error && (!manager || details.value?.status === "published");
  return (
    <dialog
      className="ec-projector"
      aria-label="签到投影"
      ref={projector.dialog}
      onClose={projector.reset}
    >
      {projector.active &&
        ((allowed ? projection(screen) : null) ?? (
          <CloudState role="status">签到投影已暂停，请联系现场工作人员。</CloudState>
        ))}
      <button type="button" className="ev-ghost" onClick={() => projector.dialog.current?.close()}>
        退出投影
      </button>
    </dialog>
  );
}
