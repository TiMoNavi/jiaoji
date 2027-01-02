import { useState } from "react";
import { CloudState } from "@jiaoji/web-kit/sky";
import { Banner } from "./priority";
import { joinOptions, type OwnedEvent } from "@jiaoji/schema";
import type { Workspace } from "../manage";
import { AdmissionPreview } from "../enrollment-rules";
import { useCommand } from "./resources";
import { publishIssues, templateNames } from "./overview-model";
import { Item, Group } from "./ui";
import { FieldRow } from "./settings";

function Publish(state: Workspace) {
  const [confirming, confirm] = useState(false);
  if (!state.event.is_owner) return <p>管理员可以完善设置，发布需要创建者本人确认。</p>;
  if (!confirming)
    return (
      <button type="button" className="host-primary" onClick={() => confirm(true)}>
        发布活动
      </button>
    );
  return <PublishReview state={state} close={() => confirm(false)} />;
}
function PublishReview({ state, close }: { state: Workspace; close: () => void }) {
  const { event, onChange } = state;
  const { busy, issue, run } = useCommand();
  const publish = () =>
    run<OwnedEvent>("/events/" + event.id + "/publish", "POST", undefined, (saved) => {
      onChange(saved);
      if (saved.code) window.location.hash = "event-invite";
    });
  return (
    <div className="org-stack">
      <p>确认发布“{event.info.title}”？发布后持链接的人可以查看邀请，报名按已保存的规则办理。</p>
      <div className="org-row">
        <button
          type="button"
          className="host-primary"
          disabled={busy}
          onClick={() => void publish()}
        >
          {busy ? "正在发布…" : "确认发布"}
        </button>
        <button type="button" className="ev-ghost" disabled={busy} onClick={close}>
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
function ResumeSetup({ event, onChange, setup }: Workspace) {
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
        <button
          type="button"
          disabled={busy}
          className="host-primary"
          onClick={() => void resume()}
        >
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

function Review(state: Workspace) {
  const { event, roster, setup } = state;
  const issues = publishIssues(event, setup.data, roster);
  const first = issues[0];
  return (
    <>
      <p>
        {joinOptions[event.join_policy].label} · 开放报名时显示“
        {joinOptions[event.join_policy].button}”
      </p>
      {!first && setup.data ? (
        <Publish {...state} />
      ) : (
        first && (
          <a className="host-primary" href={first.href}>
            {first.message}
          </a>
        )
      )}
      {!setup.data && !setup.error && (
        <CloudState role="status" compact pose="write">
          正在核对草稿…
        </CloudState>
      )}
      {roster.overview && roster.overview.total > 0 && (
        <AdmissionPreview policy={event.join_policy} admits={roster.overview.admits !== false} />
      )}
    </>
  );
}

export function Draft(state: Workspace) {
  const { event, pending, setup } = state;
  return (
    <div className="console-column console-draft" id={pending ? "event-setup" : undefined}>
      <Banner event={event} stage={state.stage}>
        <span className="org-eyebrow">
          {templateNames[setup.data?.template_id ?? event.kind]} · 草稿
        </span>
        <h2>{pending ? "草稿尚待配置" : "发布前检查"}</h2>
        {pending ? <ResumeSetup {...state} /> : <Review {...state} />}
      </Banner>
      {!pending && (
        <Group title="活动资料" prop="calendar" hint={<a href="#event-invite">看海报</a>}>
          {(["title", "time", "location", "description", "join_policy", "capacity"] as const).map(
            (name) => (
              <FieldRow name={name} event={event} key={name} />
            ),
          )}
          {event.join_policy === "roster" && (
            <Item
              label="名单"
              value={(state.roster.overview?.total ?? 0) + " 人"}
              href="#event-roster"
              action="核对"
            />
          )}
        </Group>
      )}
      <a href={pending ? "#event-actions" : "#event-edit"} className="ap-link">
        {pending ? "管理草稿" : "更多设置"}
      </a>
    </div>
  );
}
