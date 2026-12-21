"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/src/modules/event/api";

interface Consents {
  consents: { purpose: string; revokedAt: string | null }[];
  policy_versions: { match: string };
}

/**
 * “允许用于推荐”（03 第 162 行、08 第 18 条）：发布时单独勾选，默认开启并写明白；随时可以关。
 * 关闭后同场的人用 AI 找人时就不会再看到我；联系方式从来不参与推荐。
 * 没勾选过的人（服务端没有记录）显示为开启，发布时一并保存；已经设过的照服务端的状态显示。
 */
export function useMatchConsent(published: boolean) {
  const [on, setOn] = useState(true);
  const [ready, setReady] = useState(false);
  const server = useRef<{ recorded: boolean; granted: boolean; version: string } | null>(null);

  useEffect(() => {
    api<Consents>("/account/consents").then(
      (data) => {
        const match = data.consents.filter((c) => c.purpose === "match");
        const granted = match.some((c) => !c.revokedAt);
        server.current = {
          recorded: match.length > 0,
          granted,
          version: data.policy_versions.match,
        };
        // 已发布却从没勾选过：当作没开，不替本人默认打开
        setOn(match.length > 0 || published ? granted : true);
        setReady(true);
      },
      () => setReady(true),
    );
    // 只在打开时读一次
  }, []);

  /** 把当前选择存到服务端；没变化就不发请求 */
  const save = useCallback(async (value: boolean) => {
    const current = server.current;
    if (!current) return;
    if (current.recorded ? current.granted === value : !value && !current.granted) return;
    await api(
      "/account/consents/match",
      "PATCH",
      value ? { granted: true, policy_version: current.version } : { granted: false },
    );
    server.current = { ...current, recorded: true, granted: value };
  }, []);

  return { on, ready, setOn, save };
}

export function MatchConsentBox({
  on,
  ready,
  onChange,
  busy,
}: {
  on: boolean;
  ready: boolean;
  onChange: (value: boolean) => void;
  busy?: boolean;
}) {
  if (!ready) return null;
  return (
    <label className="pp-consent">
      <input
        type="checkbox"
        checked={on}
        disabled={busy}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        允许同场的人用 AI 找到我<small>联系方式不参与，可随时关闭</small>
      </span>
    </label>
  );
}
