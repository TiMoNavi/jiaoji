import type { OwnedEvent } from "@jiaoji/schema";
import type { Workspace } from "../manage";
import { ReportPanel } from "../report-panel";
import { RegistrationFormManager } from "./members";
import { Attendees } from "./participants";
import { Visibility } from "./communication";
import { AssistantPanel } from "./assistant";
import { ContinueEditing, DraftProposal, PosterEditor } from "./creative";
import { Detail, Group, Item } from "./ui";
import { FieldEditor } from "./field-editor";
import {
  competitionField,
  competitionLink,
  fieldLabels,
  fieldOf,
  settingValue,
  type Field,
} from "./field-model";
import { entryLabels } from "../create-event/model";
import { OwnerActions, OwnerDialog } from "./actions";

export type EventEditorProps = {
  event: OwnedEvent;
  onChange: (event: OwnedEvent) => void;
};

export function FieldRow({
  event,
  name,
  readOnly,
}: {
  event: OwnedEvent;
  name: Field;
  readOnly?: boolean;
}) {
  const href = "#event-change-" + name;
  const action =
    name === "registration_paused" ? (event.registration_paused ? "恢复" : "暂停") : "改";
  return (
    <Item
      label={fieldLabels[name]}
      value={settingValue(name, event)}
      action={action}
      href={readOnly ? undefined : href}
    />
  );
}

function CompetitionSetting({ event, pending, setup }: Workspace) {
  if (!competitionField(event)) return null;
  const entry = event.info.competition_entry;
  return (
    <div className="console-competition" id="event-change-competition_entry">
      <Item label="参赛方式" value={entry ? entryLabels[entry] : "未单独指定"} />
      <p className="ap-hint">
        {entry && "创建时的选择已固定。"}
        {!pending && event.status !== "cancelled" && (
          <>
            当前提交方式以
            <a className="ap-link" href={competitionLink(setup.data)}>
              现场的作品板块
            </a>
            为准。
          </>
        )}
        <a href="/organizer/new" className="ap-link">
          另办一场
        </a>
      </p>
    </div>
  );
}

function Basics(state: Workspace) {
  const { event, ended, pending } = state;
  const basics: Field[] = ["title", "time", "location", "description"];
  return (
    <Group title="活动" id="event-edit" prop="calendar">
      {basics.map((name) => (
        <FieldRow event={event} name={name} key={name} readOnly={ended || pending} />
      ))}
      <CompetitionSetting {...state} />
    </Group>
  );
}
function Registration({ event, ended, pending, roster }: Workspace) {
  const fields: Field[] = ["join_policy", "capacity", "registration_paused", "join_deadline"];
  if (ended) fields.splice(fields.indexOf("registration_paused"), 1);
  return (
    <Group title="报名" id="event-registration" prop="ticket">
      {fields.map((name) => (
        <FieldRow key={name} event={event} name={name} readOnly={ended || pending} />
      ))}
      {!pending && !ended && (
        <Item
          label="名单"
          value={roster.overview?.total ? roster.overview.total + " 人" : "导入与核对"}
          action="查看"
          href="#event-roster"
        />
      )}
      {!pending && event.status !== "cancelled" && (
        <Item
          label="报名问题"
          value={ended ? "查看题目和回答" : "问卷和回答"}
          action={ended ? "查看" : "设置"}
          href="#event-questions"
        />
      )}
    </Group>
  );
}

function Management(state: Workspace) {
  const { event, ended, ReportsManager, pending } = state;
  const published = event.status === "published";
  return (
    <Group title="其他" id="event-actions" prop="cube">
      {published && !ended && (
        <Item
          label="一起管理"
          value="管理员和其他身份"
          action={event.is_owner ? "加人" : "设置"}
          href="#event-admins"
        />
      )}
      {!ended && !pending && (
        <>
          <Item label="活动助手" value="名称、说明与权限" href="#event-assistant" action="设置" />
          <Item
            label="名单权限"
            value={
              { organizer: "只有主办方", members: "本场成员", public: "所有人" }[
                event.people_visibility
              ]
            }
            href="#event-visibility"
          />
        </>
      )}
      {published && ReportsManager && (
        <Item label="举报处理" value="核查本场内容" href="#event-moderation" action="查看" />
      )}
      {event.status !== "draft" && (
        <Item label="数据与导出" value="统计、反馈和名单" href="#event-report" action="查看" />
      )}
      <OwnerActions {...state} />
    </Group>
  );
}
const more: Field[] = [
  "subtitle",
  "keywords",
  "organizer_name",
  "audience",
  "highlights",
  "agenda",
  "notes",
  "fee",
];
function Additional({ event, ended, pending }: Workspace) {
  if (pending) return null;
  return (
    <Group title="海报与更多资料" prop="card">
      {event.status === "published" && (
        <Item
          label={ended ? "原邀请" : "发邀请"}
          value="邀请码、链接和海报"
          action="查看"
          href="#event-invite"
        />
      )}
      {!ended && (
        <Item
          label="海报背景"
          value={event.settings.poster_id ? "自选图片" : "默认背景"}
          href="#event-poster"
        />
      )}
      {more.map((name) => (
        <FieldRow event={event} name={name} key={name} readOnly={ended} />
      ))}
      {!ended && event.status === "published" && (
        <div className="org-row console-ai">
          <ContinueEditing event={event} />
          <a href="/organizer/new/chat" className="ap-link">
            历史对话
          </a>
        </div>
      )}
      {event.status === "draft" && (
        <Item label="文案" value="AI 起草介绍" href="#event-proposal" action="起草" />
      )}
    </Group>
  );
}

function panels(state: Workspace) {
  const { route, event, live, pending, ended, ReportsManager } = state;
  const { assistant, activity, enrollment, event: settings } = live.versions;
  if (pending) return;
  const published = event.status === "published";
  switch (route.anchor) {
    case "admins":
      return published && !ended && <Attendees {...state} />;
    case "assistant":
      return (
        !ended && <AssistantPanel eventId={event.id} revision={assistant + settings + activity} />
      );
    case "questions":
      return event.status !== "cancelled" && <RegistrationFormManager event={event} />;
    case "moderation":
      return (
        published &&
        ReportsManager && (
          <div id="event-moderation">
            <ReportsManager
              eventId={event.id}
              settings={event.settings}
              revision={live.versions.notification}
            />
          </div>
        )
      );
    case "report":
      return (
        event.status !== "draft" && (
          <ReportPanel eventId={event.id} revision={activity + enrollment + settings} />
        )
      );
  }
}

function SingleSetting(state: Workspace) {
  const { route, event, ended, pending } = state;
  if (ended || pending) return null;
  const name = fieldOf(route.anchor);
  if (name) return <FieldEditor key={name} name={name} {...state} />;
  if (route.anchor === "poster") return <PosterEditor {...state} />;
  if (route.anchor === "proposal" && event.status === "draft") return <DraftProposal {...state} />;
  if (route.anchor === "visibility") return <Visibility {...state} />;
  return null;
}

export function ConsoleSettings(state: Workspace) {
  const panel = panels(state);
  if (panel) return <Detail tab={state.route.returnTab ?? "settings"}>{panel}</Detail>;
  return (
    <div className="console-settings">
      <div className="console-column">
        <Basics {...state} />
        <Registration {...state} />
        <Management {...state} />
      </div>
      <Additional {...state} />
      <SingleSetting {...state} />
      <OwnerDialog key={state.route.anchor} {...state} />
    </div>
  );
}
