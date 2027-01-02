import { CloudState, PropIcon } from "@jiaoji/web-kit/sky";
import { waitlistEnabled, type OwnedEvent } from "@jiaoji/schema";
import {
  useMemberList,
  approveAll,
  memberActions,
  memberBatchLimit,
  visibleMembers,
  type MemberList,
  type MemberMode,
  type Filter,
} from "../enrollment/members";
import { useReportDownload } from "../report-panel";
import { useReload } from "./live";
import { AttendeeTable } from "./attendees/table";
import { Receipts } from "./attendees/receipts";
import { useAttendance, type Attendance } from "./attendees/attendance";
import { useExcerpts } from "./attendees/answers";
import "../enrollment/enrollment.css";
import "./attendees/table.css";
import "./attendees/controls.css";

export { RegistrationFormManager } from "../enrollment/manager";

type MembersProps = {
  event: OwnedEvent;
  onChange: () => void;
  revision?: number;
  activityRevision?: number;
  mode?: MemberMode;
};
type Toolbar = { list: MemberList; counts: ReturnType<typeof visibleMembers>["counts"] };
const anchors = {
  people: "event-members",
  checkin: "event-checkin-members",
  admins: "event-admins",
};
const titles = { pending: "待审核", active: "已报名", waitlisted: "候补", removed: "已移出" };

const filterIcons = { pending: "form", active: "team", waitlisted: "hourglass", removed: "card" };

function Filters({ list, counts }: Toolbar) {
  const { filter, setFilter, event } = list;
  if (list.mode === "admins") return null;
  const options: Filter[] = [];
  if (event.join_policy === "approval" || counts.pending || filter === "pending")
    options.push("pending");
  options.push("active");
  if (waitlistEnabled(event.info) || counts.waitlisted || filter === "waitlisted")
    options.push("waitlisted");
  return (
    <div className="attendee-tabs" role="group" aria-label="按报名状态查看">
      {options.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={filter === key}
          onClick={() => setFilter(key)}
        >
          <PropIcon name={filterIcons[key]} />
          <span>
            {titles[key]} {counts[key]}
          </span>
        </button>
      ))}
    </div>
  );
}

function Additional({ list, counts }: Toolbar) {
  const { event, items, filter } = list;
  const files = useReportDownload(event.id, list.deny, !!items);
  if (list.mode === "admins" || !items) return null;
  const filename = (event.info.title || "活动") + "-报名名单.csv";
  return (
    <div className="attendee-tools">
      {(counts.removed > 0 || filter === "removed") && (
        <button
          type="button"
          aria-pressed={filter === "removed"}
          onClick={() => list.setFilter(filter === "removed" ? "active" : "removed")}
        >
          已移出 {counts.removed}
        </button>
      )}
      <button
        type="button"
        className="attendee-link"
        onClick={() => void files.download("报名名单", filename)}
        disabled={!items.length || files.busy || files.expired}
      >
        导出名单
      </button>
      {files.message && <p role="status">{files.message}</p>}
      {files.error && (
        <p role="alert" className="ev-error">
          {files.error}
        </p>
      )}
    </div>
  );
}

function Notes({ list }: { list: MemberList }) {
  if (list.mode === "admins")
    return (
      <p>
        只有创建者能任免管理员。工作人员能补签，不能读答卷。评委还需在具体比赛中获指定才能评分。
      </p>
    );
  if (list.locked) return <p>活动已取消。你可以查看和导出原来的名单。</p>;
  if (list.ended) return <p>活动已结束，不能再通过申请或恢复入场。</p>;
  if (list.filter === "removed")
    return (
      <p>
        “放回来”需要有空位，且已补齐必答题。“允许重新报名”只解除限制。两者都不会恢复原来的职责。
      </p>
    );
  if (list.filter === "waitlisted") {
    const { starts_at, untimed } = list.event.info;
    const started = untimed || (starts_at && Date.parse(starts_at) <= Date.now());
    return (
      <p>
        {started
          ? "活动已开始，有空位时可以手动让候补的人来。"
          : "活动开始前有空位会按顺序递补并发站内通知。开始后需手动选择。"}
      </p>
    );
  }
  return null;
}

function Messages({ list, empty }: { list: MemberList; empty: boolean }) {
  const messages = {
    pending: "都审完了。",
    active: "还没有人报名。",
    waitlisted: "现在没有人排候补。",
    removed: "还没有移出过人。",
  };
  return (
    <>
      {list.error && (
        <CloudState compact role="alert" className="ev-error">
          {list.error}
        </CloudState>
      )}
      {list.readError && (
        <button type="button" onClick={() => void list.load()}>
          重新读取成员
        </button>
      )}
      {!list.items && !list.error && (
        <CloudState role="status" compact>
          正在读取报名名单…
        </CloudState>
      )}
      {list.items && !list.error && list.notice && <p role="status">{list.notice}</p>}
      {list.items && !list.error && empty && (
        <CloudState
          className="attendee-empty sky-card"
          pose={list.filter === "pending" ? "cheer" : "sleep"}
        >
          {messages[list.filter]}
        </CloudState>
      )}
    </>
  );
}

function DeskNote({ attendance }: { attendance: Attendance }) {
  if (attendance.missing)
    return (
      <p className="attendee-missing">
        <PropIcon name="ticket" />
        <span>
          这场活动还没有可补签的签到板块。<a href="#event-activities">去设置签到</a>
        </span>
      </p>
    );
  if (attendance.opens)
    return <p>签到将在{new Date(attendance.opens).toLocaleString("zh-CN")}开放，届时可补签。</p>;
  if (attendance.references?.size)
    return <p>同名时请核对本人签到页的核对号。核对号不能验证身份。</p>;
  return null;
}

function Desks({ attendance, busy }: { attendance: Attendance; busy: boolean }) {
  const { desks, desk, error, reload } = attendance;
  return (
    <>
      {desks.length > 1 && (
        <label className="attendee-desk">
          签到场次
          <select
            value={desk?.id}
            disabled={busy}
            onChange={(event) => attendance.choose(event.target.value)}
          >
            {desks.map((row) => (
              <option key={row.id} value={row.id}>
                {row.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}{" "}
          <button type="button" onClick={reload}>
            重新读取签到
          </button>
        </p>
      )}
      <DeskNote attendance={attendance} />
    </>
  );
}

function ReviewStatus({
  list,
  error,
  retry,
}: {
  list: MemberList;
  error?: string;
  retry: () => void;
}) {
  if (list.filter !== "pending" || !error) return null;
  return (
    <p role="alert" className="ev-error">
      {error}
      <button type="button" onClick={retry}>
        重新读取报名回答
      </button>
    </p>
  );
}

function ApproveAll({
  list,
  count,
  onChange,
}: {
  list: MemberList;
  count: number;
  onChange: () => void;
}) {
  if (list.locked || list.ended || count < 2) return null;
  return (
    <button
      type="button"
      disabled={list.busy}
      className="attendee-all"
      onClick={() => void approveAll(list, onChange)}
    >
      {count > memberBatchLimit
        ? "剩下 " + count + " 人，先通过前 " + memberBatchLimit + " 人"
        : "剩下 " + count + " 人全部通过"}
    </button>
  );
}

function CurrentMembers(props: MembersProps) {
  const { event, onChange, revision = 0, activityRevision = 0, mode = "people" } = props;
  const list = useMemberList(event, mode);
  useReload(revision, list.refresh);
  const controls = {
    list,
    actions: memberActions(list, onChange),
    attendance: useAttendance(list, activityRevision, revision),
  };
  const { counts, shown } = visibleMembers(list);
  const review = list.filter === "pending" && shown.length > 0;
  const answers = useExcerpts(event.id, review, revision);
  const remaining = review ? shown.filter((row) => !row.pending_decision).length : 0;
  return (
    <section
      id={anchors[mode]}
      className="attendee-list"
      aria-label={mode === "admins" ? "一起管理的人" : "报名的人"}
    >
      <Filters list={list} counts={counts} />
      <Receipts list={list} undo={controls.actions.undo} />
      <Notes list={list} />
      <Messages list={list} empty={!shown.length} />
      <ReviewStatus list={list} error={answers.error} retry={answers.load} />
      {list.filter === "active" && <Desks attendance={controls.attendance} busy={list.busy} />}
      <AttendeeTable
        key={list.filter + ":" + (controls.attendance.desk?.id ?? "")}
        {...controls}
        shown={shown}
        answers={review ? answers.data : undefined}
      />
      <ApproveAll list={list} count={remaining} onChange={onChange} />
      <Additional list={list} counts={counts} />
    </section>
  );
}

export function Members(props: MembersProps) {
  return <CurrentMembers key={props.event.id + (props.mode ?? "people")} {...props} />;
}
