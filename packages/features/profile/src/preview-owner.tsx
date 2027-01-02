"use client";

import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { PreviewAccount, type AccountState } from "./preview-account";

const Owner = createContext<PreviewAccount | null>(null);
export function usePreviewOwner() {
  return useContext(Owner);
}

export function PreviewOwner({ accountId, children }: { accountId: string; children: ReactNode }) {
  const [status, setStatus] = useState<AccountState>("ready");
  const owner = useMemo(() => new PreviewAccount(accountId, setStatus), [accountId]);
  useLayoutEffect(() => owner.watch(), [owner]);
  if (status === "failed" || status === "changed")
    return (
      <div className="paper-state" role="alert">
        {status === "changed"
          ? "登录账号已变化，已收起原来的画像。"
          : "暂时无法确认当前账号，已收起原来的画像。"}
        <button type="button" onClick={() => window.location.reload()}>
          重新打开画像
        </button>
      </div>
    );
  const pending = status === "checking";
  return (
    <Owner.Provider value={owner}>
      {pending && (
        <div className="paper-state" role="status">
          正在核对登录账号…
        </div>
      )}
      <fieldset
        disabled={pending}
        inert={pending}
        hidden={pending}
        style={{ display: pending ? "none" : "contents" }}
      >
        {children}
      </fieldset>
    </Owner.Provider>
  );
}
