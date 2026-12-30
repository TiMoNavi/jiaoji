import type { OwnedEvent } from "@jiaoji/schema";
import { useState } from "react";
import { AdmissionPreview, policyLabels } from "../enrollment-rules";
import type { RosterState } from "../roster-data";
import { Poster } from "../poster";
import { PosterDialog } from "../poster-dialog";
import {
  activityList,
  afterPublish,
  publishIssues,
  setupHints,
  templateNames,
  type Setup,
  type Stage,
} from "./overview-model";
import { useCommand, type useResource } from "./resources";
import type { EventEditorProps } from "./settings";

type OverviewProps = EventEditorProps & {
  setup: ReturnType<typeof useResource<Setup>>;
  stage: Stage;
  roster: RosterState;
};

function InvitationArt({ event, stage }: Pick<OverviewProps, "event" | "stage">) {
  const code = event.code;
  const poster = {
    eventId: event.id,
    posterId: event.settings.poster_id,
    info: event.info,
    code,
    url: code ? window.location.origin + "/e/" + code : null,
  };
  return (
    <aside className="ap-card org-poster">
      <div className="org-print">
        <Poster id="organizer" {...poster} />
      </div>
      <div className="org-stack">
        <b>{code ? "邀请海报" : "海报预览"}</b>
        {code ? (
          <>
            <span>
              邀请码 <strong>{code}</strong>
            </span>
            <PosterDialog title={event.info.title} label="海报与二维码" className="ev-ghost">
              <Poster id="share" {...poster} />
            </PosterDialog>
            <a className="ap-link" href={"/e/" + code}>
              查看邀请页
            </a>
          </>
        ) : (
          <small>创建者发布后，海报会带上本场邀请码和二维码。</small>
        )}
        {stage === "已结束" && <small>活动已结束，原邀请不再接受新报名。</small>}
      </div>
    </aside>
  );
}

function Publish({ event, onChange }: OverviewProps) {
  const [confirming, confirm] = useState(false);
  const { busy, issue, run, clear } = useCommand();
  const publish = () =>
    run<OwnedEvent>("/events/" + event.id + "/publish", "POST", undefined, onChange);
  if (!event.is_owner) return <p>管理员可以完善设置，发布需要创建者本人确认。</p>;
  if (!confirming)
    return (
      <button type="button" className="ev-primary" onClick={() => confirm(true)}>
        发布活动
      </button>
    );
  return (
    <div className="org-stack">
      <p>确认发布“{event.info.title}”？发布后持链接的人可以查看邀请，报名按已保存的规则办理。</p>
      <div className="org-row">
        <button type="button" className="ev-primary" disabled={busy} onClick={() => void publish()}>
          {busy ? "正在发布…" : "确认发布"}
        </button>
        <button
          type="button"
          className="ev-ghost"
          disabled={busy}
          onClick={() => {
            confirm(false);
            clear();
          }}
        >
          再检查一下
        </button>
      </div>
      {issue && (
        <p role="alert" className="ev-error">
          {issue} 请核对下方设置后重试。
        </p>
      )}
    </div>
  );
}

function Description({ text }: { text: string }) {
  if (text.length <= 100) return <p>{text || "还没有活动介绍"}</p>;
  return (
    <details>
      <summary>查看完整活动介绍</summary>
      <p>{text}</p>
    </details>
  );
}

function Review(props: OverviewProps) {
  const { event, setup, roster } = props;
  const issues = publishIssues(event, setup.data, roster);
  const ready = !issues.length && setup.data && !setup.loading;
  return (
    <>
      <div className="org-heading">
        <h2>发布前检查</h2>
        <a className="ap-link" href="#event-edit">
          编辑活动资料
        </a>
      </div>
      <Description text={event.info.description} />
      <b>入场方式 · {policyLabels[event.join_policy]}</b>
      {roster.overview && roster.overview.total > 0 && (
        <AdmissionPreview policy={event.join_policy} admits={roster.overview.admits !== false} />
      )}
      {!!issues.length && (
        <ul className="org-problems">
          {issues.map(({ href, message }, i) => (
            <li key={i}>
              <a href={href}>{message} ↗</a>
            </li>
          ))}
        </ul>
      )}
      {ready ? (
        <Publish {...props} />
      ) : (
        !setup.data && (
          <a href="#event-setup">{setup.loading ? "正在核对现场设置…" : "重新核对现场设置"}</a>
        )
      )}
    </>
  );
}

function Published({ event, setup, stage }: OverviewProps) {
  const action = afterPublish(event, stage, setup.data);
  return (
    <>
      <h2>
        {stage === "已结束" ? "本场活动已结束" : stage === "进行中" ? "现场进行中" : "活动已发布"}
      </h2>
      <p>{action.hint}</p>
      <dl className="org-totals">
        <div>
          <dt>已入场</dt>
          <dd>{event.member_count}</dd>
        </div>
        <div>
          <dt>待审批</dt>
          <dd>{event.pending_count}</dd>
        </div>
        <div>
          <dt>活动名额</dt>
          <dd>{event.info.capacity || "不限"}</dd>
        </div>
      </dl>
      <a href={action.href} className="ev-primary">
        {action.title}
      </a>
    </>
  );
}

function ActivityLinks({ data, event, ended }: { data: Setup; event: OwnedEvent; ended: boolean }) {
  const items = activityList(data, event);
  return (
    <>
      {!ended && <p className="org-muted">{setupHints[data.template_id]}</p>}
      {[true, false].map((active) => {
        const group = items.filter((item) => item.active === active);
        if (!group.length) return null;
        return (
          <div className="org-availability" key={String(active)}>
            <strong>{active ? "已开启" : "未开启"}</strong>
            <div className="org-row">
              {group.map((item) => (
                <a key={item.label} data-open={active} href={ended ? undefined : item.link}>
                  {item.label}
                </a>
              ))}
            </div>
          </div>
        );
      })}
      <small>
        {ended
          ? "活动已结束，已开启的板块按各自规则保留记录。"
          : "参加者只看得到已开启的入口，未到时间的会标明开放时间。"}
      </small>
    </>
  );
}

function ResumeSetup({ event, onChange, setup }: OverviewProps) {
  const { run, issue, busy } = useCommand();
  const resume = () =>
    run<OwnedEvent>("/events/" + event.id + "/setup/resume", "POST", undefined, (saved) => {
      onChange(saved);
      void setup.load();
    });
  return (
    <>
      <p>配置还没完成，已保留原草稿。请创建者继续，完成后再调整板块。</p>
      {event.is_owner && (
        <button type="button" disabled={busy} className="ev-primary" onClick={() => void resume()}>
          {busy ? "正在继续…" : "继续配置这份草稿"}
        </button>
      )}
      {issue && (
        <p role="alert" className="ev-error">
          {issue}
        </p>
      )}
    </>
  );
}

export function OrganizerOverview(props: OverviewProps) {
  const { event, setup, stage } = props;
  const { loading, load, error, data } = setup;
  return (
    <>
      <div id="event-overview" className="org-overview">
        <section className="ap-card org-stack org-next">
          <span className="org-eyebrow">
            {templateNames[data?.template_id ?? event.kind]} · {stage}
          </span>
          {data?.state === "pending" ? (
            <h2>草稿尚待配置</h2>
          ) : stage === "草稿" ? (
            <Review {...props} />
          ) : (
            <Published {...props} />
          )}
        </section>
        <InvitationArt event={event} stage={stage} />
      </div>
      <section className="ap-card org-stack" id="event-setup">
        <div className="org-heading">
          <h2>参加者的活动入口</h2>
          <button type="button" className="ap-link" disabled={loading} onClick={() => void load()}>
            {loading ? "正在核对…" : error ? "重试" : "刷新设置"}
          </button>
        </div>
        {error && (
          <p className="ev-error" role="alert">
            {error}
          </p>
        )}
        {data?.state === "pending" && <ResumeSetup {...props} />}
        {data?.state === "ready" && (
          <ActivityLinks data={data} event={event} ended={stage === "已结束"} />
        )}
      </section>
    </>
  );
}
