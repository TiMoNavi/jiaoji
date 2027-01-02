"use client";

import { useEffect, useRef, useState } from "react";
import { blockDefinition } from "@jiaoji/schema";
import { Heading, Management } from "../activity-controls";
import { labels, permissionsOf, type WindowActivity } from "./view";
import { openWindow, usableWindow, type Opened, type WindowProps } from "./access";
import type { Choices } from "./input";
import { mountWindow } from "./frame";
import { TrustedControls } from "./controls";
import "../records/records.css";
import "./window.css";
export { Settings } from "./settings";

type Launch = { choices: Choices; close: () => void; fail: () => void };
type Begin = { activity: WindowActivity; start: (choices: Choices) => void };
const initial: Choices = { nickname: false, avatar: false };

function Consent({ activity, start }: Begin) {
  const [choices, set] = useState(initial);
  useEffect(() => watch(() => set(initial)), []);
  const permissions = permissionsOf(activity);
  const fields = (["nickname", "avatar"] as const).filter((field) =>
    permissions.includes(field === "nickname" ? "self.nickname" : "self.avatar"),
  );
  return (
    <section className="ac-card ac-stack">
      <h3>打开独立窗口</h3>
      <ul className="ac-gaps">
        {permissions
          .filter((p) => !p.startsWith("self."))
          .map((p) => (
            <li key={p}>{labels[p]}</li>
          ))}
      </ul>
      {!!fields.length && <p>以下信息可选，不勾选也能用。仅本次打开有效。</p>}
      {fields.map((field) => (
        <label className="window-choice" key={field}>
          <input
            type="checkbox"
            checked={choices[field]}
            onChange={(event) => set({ ...choices, [field]: event.currentTarget.checked })}
          />
          {field === "nickname" ? "向窗口提供我的昵称" : "向窗口提供我的头像缩略图"}
        </label>
      ))}
      <div className="ac-actions">
        <button className="ac-primary" type="button" onClick={() => start(choices)}>
          打开窗口
        </button>
      </div>
    </section>
  );
}

function watch(close: () => void) {
  const hide = () => {
    if (document.hidden) close();
  };
  const accountChanged = (event: StorageEvent) => {
    if (!event.key || event.key === "jiaoji-account-logout" || event.key === "jiaoji-avatar-v")
      close();
  };
  const signals = ["jiaoji-account", "pagehide", "offline"];
  window.addEventListener("storage", accountChanged);
  for (const event of signals) window.addEventListener(event, close);
  document.addEventListener("visibilitychange", hide);
  return () => {
    for (const event of signals) window.removeEventListener(event, close);
    window.removeEventListener("storage", accountChanged);
    document.removeEventListener("visibilitychange", hide);
  };
}

function connect(
  place: HTMLElement | null,
  request: WindowProps & Launch,
  signal: AbortSignal,
  ready: (item: Opened) => void,
  fail: () => void,
) {
  const { kind, data } = request.activity;
  if (!place || !data.window || document.hidden) throw new Error("窗口已关闭");
  let fresh: Opened;
  const read = async () => {
    fresh = await openWindow(request, request.choices, signal);
    return fresh.input;
  };
  const target = { kind, approval: data.window, read };
  return mountWindow(place, target, () => ready(fresh), fail);
}

function useWindowSession(props: WindowProps & Launch) {
  const [request] = useState(props);
  const place = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<Opened>();
  useEffect(() => {
    const controller = new AbortController();
    let destroy: (() => void) | undefined;
    const stop = () => {
      controller.abort();
      destroy?.();
    };
    const fail = () => {
      stop();
      request.fail();
    };
    const stopWatching = watch(() => {
      stop();
      request.close();
    });
    try {
      destroy = connect(place.current, request, controller.signal, setOpened, fail);
    } catch {
      fail();
    }
    return () => {
      stopWatching();
      stop();
    };
  }, [request]);
  return { opened, place };
}

// 参加者页每 30 秒更新板块列表。读取出错时旧列表可能保留，超出一个刷新周期和网络超时时间即收起。
export function windowLifetime(activity: WindowActivity, now: number) {
  const until = activity.config.closes_at;
  if (!until) return 45000;
  return Math.max(0, Math.min(45000, Date.parse(until) - now));
}

function WindowSession(props: WindowProps & Launch) {
  const { opened, place } = useWindowSession(props);
  const [expire] = useState(() => props.fail);
  useEffect(() => {
    const timer = setTimeout(expire, windowLifetime(props.activity, Date.now()));
    return () => clearTimeout(timer);
  }, [props.activity, expire]);
  return (
    <section className="ac-stack window-shell">
      <div className="ac-title">
        <strong>外部窗口</strong>
        <button type="button" className="ac-link" onClick={props.close}>
          关闭并收回本次授权
        </button>
      </div>
      {!opened && <p role="status">正在核对账号与窗口权限…</p>}
      <div ref={place} />
      {opened && <TrustedControls {...props} opened={opened} failed={props.fail} />}
    </section>
  );
}

function Launcher(props: WindowProps) {
  const [choice, set] = useState<Choices>();
  const [error, setError] = useState(false);
  const close = () => set(undefined);
  const fail = () => {
    close();
    setError(true);
  };
  const start = (value: Choices) => {
    setError(false);
    set(value);
  };
  if (choice) {
    const { mine, can_submit, can_withdraw } = props.activity.data;
    const revision = [can_submit, can_withdraw, ...mine.map((r) => r.id)].join("/");
    return <WindowSession key={revision} {...props} choices={choice} close={close} fail={fail} />;
  }
  return (
    <>
      {error && (
        <p role="alert" className="ac-error">
          窗口暂时用不了。请核对登录状态与本机窗口是否已开启，再重新打开。如刚提交过，请先刷新查看记录。
        </p>
      )}
      <Consent activity={props.activity} start={start} />
    </>
  );
}

export function Member(props: WindowProps) {
  const { activity, eventId, organizer, ended, onChange } = props;
  const { id, data, version } = activity;
  return (
    <>
      <Heading {...props} summary={blockDefinition(activity.kind).description} />
      {organizer && (
        <Management eventId={eventId} activityId={id}>
          管理窗口和权限
        </Management>
      )}
      {usableWindow(activity, ended) ? (
        <Launcher
          key={[eventId, id, version, data.commit_scope, data.window?.digest].join("/")}
          {...props}
        />
      ) : (
        <div className="ac-actions">
          <p role="status">窗口暂时用不了，请核对开放时间或联系主办方。</p>
          <button type="button" className="ac-link" onClick={() => void onChange()}>
            刷新
          </button>
        </div>
      )}
    </>
  );
}
