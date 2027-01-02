import { useEffect, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";

type Consent = {
  consents: { purpose: string; revokedAt: string | null }[];
  policy_versions: { match: string };
};
type Choice = { version: string; on: boolean };
async function read(signal: AbortSignal): Promise<Choice> {
  const data = await api<Consent>(
    "/account/consents",
    "GET",
    undefined,
    AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  );
  const version = data.policy_versions?.match;
  if (!version || !Array.isArray(data.consents)) throw new Error("暂时无法核对推荐授权");
  return { version, on: data.consents.some((c) => c.purpose === "match" && c.revokedAt === null) };
}

function usePermission() {
  const [choice, set] = useState<Choice>();
  const [version, reload] = useState(0);
  const [busy, wait] = useState(false);
  const [error, notice] = useState("");
  useEffect(() => {
    const request = new AbortController();
    notice("");
    void read(request.signal).then(
      (result) => {
        if (!request.signal.aborted) set(result);
      },
      (reason) => {
        if (!request.signal.aborted) notice(errorText(reason));
      },
    );
    return () => request.abort();
  }, [version]);
  async function toggle() {
    if (!choice || busy) return;
    wait(true);
    const body = choice.on ? { granted: false } : { granted: true, policy_version: choice.version };
    try {
      await api("/account/consents/match", "PATCH", body, AbortSignal.timeout(15000));
      set({ ...choice, on: !choice.on });
    } catch (reason) {
      set(undefined);
      notice(errorText(reason));
    } finally {
      wait(false);
    }
  }
  return { choice, busy, error, toggle, retry: () => reload((n) => n + 1) };
}

export function Permission({ settings }: { settings: () => void }) {
  const { choice, busy, error, toggle, retry } = usePermission();
  return (
    <section>
      <h3>别人能刷到我</h3>
      <div className="jd-chips">
        {choice ? (
          <button type="button" disabled={busy} aria-pressed={choice.on} onClick={toggle}>
            允许推荐我
          </button>
        ) : error ? (
          <button type="button" onClick={retry}>
            重新读取
          </button>
        ) : (
          <span role="status">正在核对授权…</span>
        )}
        <button type="button" onClick={settings}>
          免打扰和次数
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <p>适用于所有活动。关闭后，别人不会再刷到你，你仍可以找人。开启后也遵守免打扰设置。</p>
    </section>
  );
}
