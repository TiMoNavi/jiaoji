import type { EventSettingsEdit, OwnedEvent, JoinPolicy } from "@jiaoji/schema";
import {
  directNotice,
  prefillNotice,
  PolicyOptions,
  rosterProblem,
  type EnrollmentSource,
} from "../enrollment-rules";
import { useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { fromInputTime, toInputTime } from "@jiaoji/web-kit/event/format";
import { useLiveField } from "./live";
import { Input } from "../controls";

export type EventEditorProps = {
  event: OwnedEvent;
  onChange: (event: OwnedEvent) => void;
};

type SettingProps = {
  title: string;
  note: string;
  enabled: boolean;
  saving: boolean;
  change: () => void;
  label?: string;
};

function SwitchSetting({ title, note, enabled, saving, change, label }: SettingProps) {
  return (
    <div className="ap-switch-row">
      <div>
        <b>{title}</b>
        <small>{note}</small>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={label}
        className="ap-switch"
        disabled={saving}
        onClick={change}
      >
        <i />
      </button>
    </div>
  );
}

type RegistrationProps = EventEditorProps & Pick<EnrollmentSource, "roster">;
function useRegistrationSettings({ event, onChange, roster }: RegistrationProps) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [capacity, setCapacity] = useLiveField(
    event.info.capacity ? String(event.info.capacity) : "",
  );

  const blocked = rosterProblem({ event, roster }, true);
  async function save(change: Record<string, unknown>) {
    if (change.join_policy === "roster" && blocked) return setError(blocked);
    setSaving(true);
    setError("");
    try {
      onChange(
        await api<OwnedEvent>(`/events/${event.id}`, "PATCH", change, AbortSignal.timeout(15000)),
      );
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  }
  return { event, blocked, saving, error, capacity, setCapacity, save };
}

type RegistrationState = ReturnType<typeof useRegistrationSettings>;
function Capacity({ event, saving, save, capacity, setCapacity }: RegistrationState) {
  return (
    <label className="ap-field-row">
      <span>名额</span>
      <span className="ap-inline">
        <Input
          type="number"
          min={1}
          max={5000}
          placeholder="不限"
          value={capacity}
          onChange={(e) => setCapacity(e.target.value)}
        />
        <button
          type="button"
          className="ap-pill"
          disabled={saving || capacity === (event.info.capacity ? String(event.info.capacity) : "")}
          onClick={() => void save({ capacity: capacity ? Number(capacity) : null })}
        >
          保存
        </button>
      </span>
    </label>
  );
}

function Deadline({ event, save, saving }: RegistrationState) {
  const current = toInputTime(event.join_deadline);
  const [value, change] = useLiveField(current);
  const clear = !!current && value === current;
  return (
    <label className="ap-field-row">
      <span>报名截止</span>
      <span className="ap-inline">
        <Input
          type="datetime-local"
          value={value}
          disabled={saving}
          onChange={(e) => change(e.target.value)}
        />
        <button
          type="button"
          className="ap-pill"
          disabled={saving || (!current && !value)}
          onClick={() => (clear ? change("") : void save({ join_deadline: fromInputTime(value) }))}
        >
          {clear ? "清空" : !value && current ? "取消截止" : "保存"}
        </button>
      </span>
    </label>
  );
}

function RegistrationSwitches({ event, saving, save, blocked }: RegistrationState) {
  return (
    <>
      <SwitchSetting
        title="暂停普通报名"
        label="暂停普通报名"
        note="只影响普通报名，不影响已入场的人。要暂停名单直通，需另行调整名单用途。"
        enabled={event.registration_paused}
        saving={saving}
        change={() => void save({ registration_paused: !event.registration_paused })}
      />
      <label className="ap-field-row">
        谁能进场
        <select
          className="ap-select"
          value={event.join_policy}
          disabled={saving}
          onChange={(e) => void save({ join_policy: e.target.value as JoinPolicy })}
        >
          <PolicyOptions blocked={blocked} />
        </select>
      </label>
      {blocked && <p className="ap-hint">{blocked}</p>}
    </>
  );
}

/** 暂停与审批方式即时保存，名额和截止时间填好再保存。 */
export function Registration(props: RegistrationProps) {
  const state = useRegistrationSettings(props);
  const { error } = state;
  return (
    <section id="event-registration" className="ap-card ap-registration">
      <h2>报名设置</h2>
      <RegistrationSwitches {...state} />
      {!!props.roster?.overview?.total && (
        <p className="ap-hint">
          {props.roster.overview.admits === false ? prefillNotice : directNotice}
        </p>
      )}
      <Capacity {...state} />
      <Deadline {...state} />
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}

function useSectionSettings({ event, onChange }: EventEditorProps) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const { plaza, album } = event.settings;

  async function save(settings: EventSettingsEdit) {
    setSaving(true);
    setError("");
    try {
      onChange(
        await api<OwnedEvent>(
          `/events/${event.id}`,
          "PATCH",
          { settings },
          AbortSignal.timeout(15000),
        ),
      );
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  }
  return { plaza, album, saving, save, error };
}

function PlazaSettings(props: ReturnType<typeof useSectionSettings>) {
  const { plaza, saving, save } = props;
  return (
    <>
      <SwitchSetting
        title="广场"
        label="广场"
        note={
          plaza.enabled
            ? "各广场按各自设置开放，关闭总开关会同时停用相册。"
            : "所有广场和相册都已关闭，之前的帖子会保留。"
        }
        enabled={plaza.enabled}
        saving={saving}
        change={() => void save({ plaza: { enabled: !plaza.enabled } })}
      />
      {plaza.enabled && <OpenPlazaSettings {...props} />}
    </>
  );
}

function OpenPlazaSettings({ plaza, album, saving, save }: ReturnType<typeof useSectionSettings>) {
  return (
    <>
      <SwitchSetting
        title="默认只有主办方能发帖"
        label="只有主办方能发帖"
        note={
          plaza.posting === "organizer"
            ? "跟随本场设置的广场只允许主办方发帖。"
            : "跟随本场设置的广场允许所有成员发帖。"
        }
        enabled={plaza.posting === "organizer"}
        saving={saving}
        change={() =>
          void save({ plaza: { posting: plaza.posting === "organizer" ? "members" : "organizer" } })
        }
      />
      <SwitchSetting
        title="相册"
        label="相册"
        note={album.enabled ? "各相册只汇集关联广场里的图片。" : "所有相册都已关闭。"}
        enabled={album.enabled}
        saving={saving}
        change={() => void save({ album: { enabled: !album.enabled } })}
      />
    </>
  );
}

/** 板块设置：广场和相册开不开，谁能发帖。改完立刻保存；关掉只是不显示，之前的内容都保留 */
export function Sections(props: EventEditorProps) {
  const state = useSectionSettings(props);
  const { error } = state;
  return (
    <section id="event-content" className="ap-card ap-registration">
      <h2>广场和相册总开关</h2>
      <PlazaSettings {...state} />
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}
