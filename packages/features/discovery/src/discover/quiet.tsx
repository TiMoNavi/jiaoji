import { useEffect, useState } from "react";
import { BellOff, Check, X } from "lucide-react";
import { errorText } from "@jiaoji/api-client";
import type { SetExposurePreferences } from "@jiaoji/schema";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { preferences } from "./requests";

type Limit = SetExposurePreferences;
type Settings = ReturnType<typeof useSettings>;
function useSettings() {
  const [data, setData] = useState<Limit>();
  const [error, showError] = useState("");
  const [busy, wait] = useState(false);
  const [nonce, retry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    showError("");
    void preferences(undefined, request.signal).then(
      (value) => {
        if (!request.signal.aborted) setData(value);
      },
      (failure) => {
        if (!request.signal.aborted) showError(errorText(failure));
      },
    );
    return () => request.abort();
  }, [nonce]);
  async function save(close: () => void) {
    if (busy || !data) return;
    wait(true);
    showError("");
    try {
      await preferences({ quiet: data.quiet, max_intros_today: data.max_intros_today });
      close();
    } catch (failure) {
      wait(false);
      showError(errorText(failure));
    }
  }
  return { data, setData, busy, error, retry: () => retry((n) => n + 1), save };
}

function Fields({ settings, data }: { settings: Settings; data: Limit }) {
  const { setData, busy } = settings;
  return (
    <fieldset disabled={busy} className="jd-stack">
      <label className="jd-switch">
        <BellOff size={20} />
        免打扰
        <input
          type="checkbox"
          checked={data.quiet}
          onChange={(e) => setData({ ...data, quiet: e.target.checked })}
        />
      </label>
      <small>开启后不再把你推荐给别人，直到你主动关闭。你仍然可以找人。</small>
      <label>
        今天最多被推荐几次
        <select
          value={data.max_intros_today ?? ""}
          onChange={(e) =>
            setData({
              ...data,
              max_intros_today: e.target.value === "" ? null : Number(e.target.value),
            })
          }
        >
          <option value="">使用默认规则</option>
          {Array.from({ length: 13 }, (_, n) => (
            <option key={n} value={n}>
              {n} 次
            </option>
          ))}
        </select>
      </label>
      <small>所有活动共用这个上限。按世界时计算，次日北京时间 08:00 恢复默认。</small>
    </fieldset>
  );
}

export function QuietDialog({ close }: { close: () => void }) {
  const settings = useSettings();
  const { data, error, busy, retry, save } = settings;
  const dismiss = () => {
    if (!busy) close();
  };
  return (
    <PaperDialog className="jd-dialog" label="被推荐设置" onClose={dismiss}>
      <div className="jd-stack">
        <header>
          <h2>被推荐设置</h2>
          <button aria-label="关闭" onClick={dismiss} disabled={busy}>
            <X />
          </button>
        </header>
        {data ? (
          <Fields settings={settings} data={data} />
        ) : (
          !error && <p role="status">正在读取设置…</p>
        )}
        {error && <p role="alert">{error}</p>}
        {!data && error && (
          <button className="jd-light" onClick={retry}>
            重新读取
          </button>
        )}
        {data && (
          <button className="jd-primary" disabled={busy} onClick={() => save(close)}>
            <Check size={17} />
            {busy ? "正在保存…" : "保存设置"}
          </button>
        )}
      </div>
    </PaperDialog>
  );
}
