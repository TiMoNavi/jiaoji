"use client";

import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";

import { checkOwner, WrongOwner, type PreviewAccount } from "./preview-account";

interface Consents {
  owner_id: string;
  consents: { purpose: string; revokedAt: string | null }[];
  policy_versions: { match: string };
}

type Choice = {
  owner: PreviewAccount;
  version: string;
  saved: boolean | null;
  selected: boolean | null;
  saving: boolean;
  error: string;
  signal: AbortSignal;
};
type RequestKey = { owner: PreviewAccount | undefined; revision: number };
type Loaded = { key: RequestKey; choice?: Choice; failure?: string };

export async function readChoice(owner: PreviewAccount, signal: AbortSignal): Promise<Choice> {
  const active = AbortSignal.any([signal, owner.signal, AbortSignal.timeout(15_000)]);
  const data = await api<Consents>("/account/consents", "GET", undefined, active);
  active.throwIfAborted();
  checkOwner(owner.id, data?.owner_id);
  const rows = data.consents.filter((item) => item.purpose === "match");
  if (!data.policy_versions.match) throw new Error("未取得推荐授权版本，请重新读取");
  return {
    owner,
    version: data.policy_versions.match,
    saved: rows.length ? rows.some((item) => item.revokedAt === null) : null,
    selected: null,
    saving: false,
    error: "",
    signal,
  };
}

function useSavedChoice(owner: PreviewAccount | undefined) {
  const [revision, setRevision] = useState(0);
  const key = useMemo(() => ({ owner, revision }), [owner, revision]);
  const [loaded, setLoaded] = useState<Loaded>();
  useEffect(() => {
    if (!key.owner) return;
    const controller = new AbortController();
    const { signal } = controller;
    void readChoice(key.owner, signal).then(
      (choice) => {
        if (!signal.aborted) setLoaded({ key, choice });
      },
      (reason) => {
        if (signal.aborted) return;
        if (reason instanceof WrongOwner) key.owner?.discard("changed");
        setLoaded({ key, failure: errorText(reason) });
      },
    );
    return () => controller.abort();
  }, [key]);
  const current = loaded?.key === key ? loaded : undefined;
  function update(patch: Partial<Choice>) {
    setLoaded((previous) =>
      previous?.key === key && previous.choice
        ? { key, choice: { ...previous.choice, ...patch } }
        : previous,
    );
  }
  const reload = () => setRevision((value) => value + 1);
  return { choice: current?.choice, loadError: current?.failure, reload, update };
}

export async function saveChoice(
  choice: Choice,
  value: boolean,
  update: (patch: Partial<Choice>) => void,
) {
  if (choice.saved === value) return;
  update({ saving: true, error: "" });
  try {
    const body = {
      owner_id: choice.owner.id,
      granted: value,
      ...(value ? { policy_version: choice.version } : {}),
    };
    await choice.owner.write(choice.signal, async (current) => {
      const signal = AbortSignal.any([current, AbortSignal.timeout(15_000)]);
      const result = await api<{ owner_id?: string } | undefined>(
        "/account/consents/match",
        "PATCH",
        body,
        signal,
      );
      signal.throwIfAborted();
      if (result !== undefined) checkOwner(choice.owner.id, result?.owner_id);
    });
    update({ saved: value, selected: null });
  } catch (failure) {
    // 网络中断时无法断定写入是否生效。重试或改选都要重新确认。
    update({ saved: null });
    throw failure;
  } finally {
    update({ saving: false });
  }
}

export function useMatchConsent(owner: PreviewAccount | undefined, published: boolean) {
  const { choice, loadError, reload, update } = useSavedChoice(owner);
  const on = choice?.selected ?? choice?.saved ?? !published;
  function change(value: boolean) {
    if (!choice || choice.saving) return;
    update({ selected: value, error: "" });
    if (published)
      void saveChoice(choice, value, update).catch((reason) =>
        update({ error: errorText(reason) }),
      );
  }
  async function beforePublish() {
    if (!choice || choice.saving || choice.error) throw new Error("请先确认推荐设置，再发布画像");
    // 从未选择时默认授权只由服务端决定，避免旧页面覆盖别处已经保存的关闭选择。
    if (choice.selected !== null || (published && choice.saved === null))
      await saveChoice(choice, on, update);
    if (choice.signal.aborted) throw new Error("账号状态已变化，请重新打开画像");
  }
  return {
    on,
    change,
    beforePublish,
    reload,
    loadError,
    ready: !!choice,
    saving: choice?.saving,
    saveError: choice?.error,
  };
}

type Control = { consent: ReturnType<typeof useMatchConsent>; busy: boolean };
function RetryConsent({ consent }: Pick<Control, "consent">) {
  const retry = consent.loadError ? consent.reload : () => consent.change(consent.on);
  return (
    <div className="pp-error" role="alert">
      {consent.loadError || consent.saveError}
      <button type="button" onClick={retry}>
        {consent.loadError ? "重新读取推荐设置" : "重新保存推荐设置"}
      </button>
    </div>
  );
}

export function MatchConsentBox({ consent, busy }: Control) {
  if (consent.loadError) return <RetryConsent consent={consent} />;
  if (!consent.ready)
    return (
      <p role="status" className="pp-meta">
        正在读取推荐设置…
      </p>
    );
  return (
    <>
      <label className="pp-consent">
        <input
          type="checkbox"
          checked={consent.on}
          disabled={consent.saving || (busy && !consent.saveError)}
          onChange={(event) => consent.change(event.target.checked)}
        />
        <span>
          允许同场的人用 AI 找到我
          <small>{consent.saving ? "正在保存推荐设置…" : "联系方式不参与，可随时关闭"}</small>
        </span>
      </label>
      {consent.saveError && <RetryConsent consent={consent} />}
    </>
  );
}
