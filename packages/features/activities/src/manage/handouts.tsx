import type { ScheduleHandouts, ScheduleItem } from "@jiaoji/schema";
import { useState } from "react";
import { EntryFiles, FilesNotice, type useEntryFiles } from "../activity-files";
import type { Schedule, Run } from "../activity-types";
import { handoutAccess } from "../handouts";
import { useCommand } from "./commands";
import type { EventClock } from "./clock";
import "../activity-member.css";
import "../activity-member-cards.css";
import "../handouts.css";

type Props = {
  eventId: string;
  activity: Schedule;
  item: ScheduleItem;
  run: Run;
  busy: boolean;
  clock: EventClock;
  files: ReturnType<typeof useEntryFiles>;
};

export const withdrawalWarning = "现有资料将撤下，旧下载链接永久失效。重新开放时需要重新上传。";

function Consent({ busy, enable }: { busy: boolean; enable: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  return (
    <div className="ec-stack">
      <label className="ec-check">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        我已取得讲者授权，允许本场成员在活动期间及结束后下载资料。
      </label>
      <button type="button" className="ev-primary" disabled={!confirmed || busy} onClick={enable}>
        开放讲者资料
      </button>
    </div>
  );
}

type Access = ReturnType<typeof handoutAccess>;
function Collection({ files, clock, access }: Pick<Props, "files" | "clock"> & { access: Access }) {
  if (!access.read || !access.entry)
    return <p className="act-hint">日程已关闭。重新开放日程后，成员仍能下载这些资料。</p>;
  return (
    <div className="ac-member">
      <small>
        {access.upload
          ? "附件检查通过后，本场成员即可下载。改环节名称或主讲人会撤回授权。"
          : "活动已结束。仍可下载或撤下已有附件，不能再上传。"}
      </small>
      <FilesNotice list={files} />
      {!files.error && !files.loading && (
        <EntryFiles
          key={access.entry + String(access.upload)}
          list={files}
          entryId={access.entry}
          canUpload={access.upload}
          canRemove={access.revoke}
          timeZone={clock.zone}
        />
      )}
    </div>
  );
}

function useHandoutChange({ eventId, activity, item, run }: Props) {
  const act = useCommand(eventId, activity.id, run);
  return (on: boolean) => {
    const input: ScheduleHandouts = { item_id: item.id, on };
    if (!on && !window.confirm(`撤回“${item.title}”的讲者资料授权？${withdrawalWarning}`)) return;
    void act("handouts", input);
  };
}

export function Handouts(props: Props) {
  const { activity, item, busy, clock } = props;
  const access = handoutAccess(activity, item.id, clock);
  const change = useHandoutChange(props);
  if (!access.enable && !access.revoke) return null;
  const status = access.revoke ? "已授权" : "未开放";
  return (
    <details className="ec-disclosure ec-handouts">
      <summary aria-label={`${item.title}的讲者资料，${status}`}>
        讲者资料 <small>{status}</small>
      </summary>
      <div className="ec-stack">
        {access.enable ? (
          <Consent
            key={JSON.stringify([item.title, item.speaker])}
            busy={busy}
            enable={() => change(true)}
          />
        ) : (
          <>
            <Collection {...props} access={access} />
            <button
              type="button"
              className="ap-link ec-danger"
              disabled={busy}
              onClick={() => change(false)}
            >
              撤回资料授权
            </button>
          </>
        )}
      </div>
    </details>
  );
}
