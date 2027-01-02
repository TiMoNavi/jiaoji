"use client";
import { useEffect, useState } from "react";
import { PosterDialog, posterText } from "@jiaoji/web-kit/poster";
import type { ActivityView } from "@jiaoji/schema";
import type { BlockProps } from "../activity-types";
import type { Action } from "../teams/actions";
import { stageOf } from "../activity-state";
import { posterAccount, readPoster, type Subject, type Adapter } from "./read";
import "./tools.css";

type Props = {
  state: { props: BlockProps<ActivityView>; busy: boolean; act: Action };
  adapter: Adapter;
  subject: Subject;
  title: string;
  allowImage?: boolean;
};

function useAccount(id: string) {
  const [attempt, retry] = useState(0);
  const [result, update] = useState<{ target: string; account?: string }>();
  useEffect(() => {
    const task = new AbortController();
    const signal = AbortSignal.any([task.signal, AbortSignal.timeout(10_000)]);
    void posterAccount(signal).then(
      (account) => {
        if (!task.signal.aborted) update({ target: id, account });
      },
      () => {
        if (!task.signal.aborted) update({ target: id });
      },
    );
    return () => task.abort();
  }, [id, attempt]);
  return {
    result: result?.target === id ? result : undefined,
    retry: () => {
      update(undefined);
      retry((n) => n + 1);
    },
  };
}

type Member = Props & { userId: string };

function ShareImage({ state, subject, title, userId, adapter, allowImage = true }: Member) {
  const { eventId, code, timeZone, activity } = state.props;
  const target = { kind: activity.kind, activity: activity.id, target: subject.id };
  const input = { eventId, code, timeZone, target, userId, adapter };
  const signature = JSON.stringify([
    activity.version,
    subject.poster_members,
    subject.members.length,
  ]);
  if (!allowImage) return <p className="ac-muted">招募已停止。已生成的海报仍可扫码查看本队。</p>;
  return (
    <PosterDialog
      key={signature}
      title={posterText(title) || adapter.label}
      label={"预览" + adapter.label}
      className="ac-secondary"
      read={(signal) => readPoster(input, signal)}
    />
  );
}

function setConsent({ state, subject, userId, adapter }: Member, consent: boolean) {
  const input = { [adapter.field]: subject.id, consent, expected_user_id: userId };
  void state.act(
    "poster",
    input,
    consent ? "已确认署名。含联系方式的昵称不会印出。" : "已撤回，之后生成的海报不再显示你的署名。",
  );
}

function Authorization(props: Member) {
  const { state, subject, userId, adapter } = props;
  const { activity, ended } = state.props;
  const active = stageOf(activity, ended) === "active";
  const granted = subject.poster_members?.some((item) => item.user_id === userId);
  const change = (consent: boolean) => setConsent(props, consent);
  const withdraw = (
    <button type="button" className="ac-link" disabled={state.busy} onClick={() => change(false)}>
      撤回署名
    </button>
  );
  return (
    <div className="ac-actions">
      {!granted && active && (
        <button
          type="button"
          className="ac-link"
          disabled={state.busy}
          onClick={() => change(true)}
        >
          同意在这张海报上署名
        </button>
      )}
      {granted && <span className="ac-muted">已同意署名</span>}
      {granted ? (
        withdraw
      ) : (
        <details>
          <summary>为什么我的名字没显示？</summary>
          <p className="ac-muted">
            未同意署名或昵称含联系方式时不会印出。{adapter.help}以前同意过，仍可撤回。
          </p>
          {withdraw}
        </details>
      )}
    </div>
  );
}

function MemberOptions(props: Member) {
  const { subject, adapter, userId } = props;
  if (!subject.members.some((member) => member.user_id === userId))
    return <p className="ac-muted">{adapter.help}</p>;
  return (
    <>
      <p className="ac-muted">
        同意署名后会印上你的昵称、公开头像和已确认的分工。没有可用的公开头像时用默认卡通图。
        其他成员只计人数。已保存的图片无法收回。
      </p>
      <Authorization {...props} />
      <ShareImage {...props} />
    </>
  );
}

export function PosterTools(props: Props) {
  const { result, retry } = useAccount(props.subject.id);
  return (
    <section className="ac-poster-tools" aria-label={props.adapter.label}>
      <h4>{props.adapter.label}</h4>
      {!result ? (
        <p role="status">正在核对本人身份…</p>
      ) : result.account ? (
        <MemberOptions {...props} userId={result.account} />
      ) : (
        <div role="alert" className="ac-actions">
          暂时无法核对本人身份。
          <button type="button" className="ac-link" onClick={retry}>
            重试
          </button>
        </div>
      )}
    </section>
  );
}
