import type { EventSettingsEdit, OwnedEvent } from "@jiaoji/schema";
import { useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import type { EventEditorProps } from "./settings";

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
