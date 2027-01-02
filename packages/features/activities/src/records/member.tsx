"use client";

import { CloudState } from "@jiaoji/web-kit/sky";
import { blockDefinition, Uuid } from "@jiaoji/schema";
import { Heading, Management, Confirm } from "../activity-controls";
import { stageOf, type Stage } from "../activity-state";
import type { MemberPage } from "../module-pages";
import { matchesPageAccount } from "@jiaoji/web-kit/lib/session";
import { useCommand, useWrite, useRead } from "../manage/commands";
import { rules, type RecordActivity } from "./view";
import { Answers, EntryForm } from "./answers";
import { RecordImage } from "./image";

type Props = MemberPage<RecordActivity>;
type ListProps = { activity: RecordActivity; busy: boolean; withdraw?: (id: string) => void };

function Results({ activity }: Pick<Props, "activity">) {
  const { count = 0, totals, content } = activity.data;
  if (!totals) return null;
  return (
    <section className="record-stack" aria-label="票数汇总">
      <h3>投票结果 · 共 {count} 票</h3>
      {content?.options?.map((choice) => {
        const votes = totals[choice] ?? 0;
        return (
          <div key={choice} className="record-result">
            <span>{choice}</span>
            <strong>{votes} 票</strong>
            <progress aria-label={choice} value={votes} max={count || 1} />
          </div>
        );
      })}
    </section>
  );
}

function Entries({ activity, busy, withdraw }: ListProps) {
  const { mine, items, content } = activity.data;
  const rows = items ?? mine;
  const label = rules(activity).withdrawLabel ?? "撤回";
  if (!rows.length) return null;
  return (
    <section className="record-stack" aria-label={items ? "本场登记" : "我的提交"}>
      <h3>{items ? "本场登记 · " + rows.length : "我的提交"}</h3>
      <ol className="record-stack">
        {rows.map((row, index) => (
          <li className="ac-card" data-mine={row.mine} key={row.id}>
            <div className="ac-title">
              {items && <b>第 {index + 1} 份</b>}
              {row.mine && <span className="ac-badge">{items ? "我" : "已提交"}</span>}
            </div>
            {Object.keys(row.values).length > 0 && (
              <Answers fields={content?.questions ?? []} values={row.values} />
            )}
            {row.mine && withdraw && (
              <Confirm
                label={label}
                disabled={busy}
                question="撤回后会移除这份记录，仍在开放时间内可以重新提交。"
                onConfirm={() => withdraw(row.id)}
              />
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Notice({ activity }: Pick<Props, "activity">) {
  const { content, count = 0, can_submit, mine } = activity.data;
  const capacity = content?.capacity;
  if (!capacity) return null;
  const remaining = Math.max(0, capacity - count);
  return (
    <div className="ac-card">
      <div className="ac-title">
        <strong>
          {count} / {capacity} 个名额
        </strong>
        <span>{remaining ? "还剩 " + remaining + " 个名额" : "名额已满"}</span>
      </div>
      <progress value={count} max={capacity} aria-label="已占名额" />
      {!can_submit && !mine.length && !remaining && <small>有人撤回时会空出名额。</small>}
    </div>
  );
}

function Participation(props: Props) {
  const account = useRead<{ id: string }>("/account/me");
  if (account.error)
    return (
      <div role="alert" className="ac-actions">
        <p>暂时无法确认登录账号。</p>
        <button type="button" className="ac-link" onClick={account.retry}>
          重新核对
        </button>
      </div>
    );
  if (!account.value) return <p role="status">正在确认登录账号…</p>;
  const identity = Uuid.safeParse(account.value.id);
  if (!identity.success || !matchesPageAccount(identity.data) || !props.activity.data.commit_scope)
    return <p role="alert">登录账号或入场记录已变化，请刷新页面后再试。</p>;
  return <BoundEntry {...props} userId={identity.data} />;
}

function BoundEntry({ activity, eventId, onChange, ended, userId }: Props & { userId: string }) {
  const write = useWrite(onChange);
  const send = useCommand(eventId, activity.id, write.run);
  const { version, data } = activity;
  const scope = { version, expected_user_id: userId, commit_scope: data.commit_scope };
  const active = stageOf(activity, ended) === "active";
  const withdraw =
    active && data.can_withdraw
      ? (id: string) => void send("withdraw", { ...scope, id })
      : undefined;
  return (
    <>
      <Notice activity={activity} />
      {active && data.can_submit && (
        <EntryForm
          activity={activity}
          busy={write.busy}
          submit={(values) => send("submit", { ...scope, values })}
        />
      )}
      {write.failure && (
        <p role="alert" className="ac-error">
          {write.failure}
        </p>
      )}
      {write.saved && (
        <CloudState compact pose="cheer" role="status">
          操作已保存
        </CloudState>
      )}
      <Results activity={activity} />
      <Entries activity={activity} busy={write.busy} withdraw={withdraw} />
    </>
  );
}

export function hiddenPicture(activity: RecordActivity, stage: Stage) {
  if (
    !activity.data.content ||
    activity.data.content.body ||
    rules(activity).cardinality !== "none"
  )
    return;
  if (stage === "past") return "图文展示已截止，配图已收起。";
  if (stage === "ended") return "活动已结束，配图已收起。";
}

export function RecordMember(props: Props) {
  const { activity, eventId, organizer, ended, onChange } = props;
  const { data } = activity;
  const stage = stageOf(activity, ended);
  const opened = stage !== "closed" && stage !== "upcoming";
  return (
    <>
      <Heading {...props} summary={blockDefinition(activity.kind).access.member} />
      {organizer && (
        <Management eventId={eventId} activityId={activity.id}>
          管理这项内容
        </Management>
      )}
      {opened && !data.content && (
        <div className="ac-actions">
          <p>暂未读到内容，请刷新后查看。</p>
          <button className="ac-link" type="button" onClick={() => void onChange()}>
            刷新
          </button>
        </div>
      )}
      {opened && data.content && (
        <>
          {data.content.body && <p className="record-body">{data.content.body}</p>}
          <Picture eventId={eventId} activity={activity} stage={stage} />
          {rules(activity).cardinality !== "none" && (
            <Participation
              key={[activity.id, activity.version, data.commit_scope].join("/")}
              {...props}
            />
          )}
        </>
      )}
    </>
  );
}
function Picture({
  eventId,
  activity,
  stage,
}: Pick<Props, "eventId" | "activity"> & { stage: Stage }) {
  const message = hiddenPicture(activity, stage);
  if (message)
    return (
      <CloudState className="ac-empty" role="status">
        {message}
      </CloudState>
    );
  if (stage === "active" && activity.data.has_image)
    return <RecordImage eventId={eventId} activity={activity} />;
  return null;
}
