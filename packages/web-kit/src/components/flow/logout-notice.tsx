"use client";

import { useLayoutEffect, useId, useRef } from "react";
import { useLogout } from "../../lib/session";
import { Button } from "../aui/button-clean";

function Pending() {
  return (
    <div
      role="status"
      style={{
        position: "fixed",
        bottom: "max(24px,env(safe-area-inset-bottom))",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 1200,
        pointerEvents: "none",
        padding: "10px 18px",
        background: "#242528",
        color: "white",
        borderRadius: 20,
        fontSize: 14,
      }}
    >
      正在退出登录…
    </div>
  );
}

const modalStyle = {
  width: "min(22rem,calc(100% - 32px))",
  margin: "auto",
  height: "fit-content",
  maxHeight: "calc(100dvh - 40px)",
  overflowY: "auto",
  boxSizing: "border-box",
  padding: "24px",
  border: "none",
  borderRadius: 20,
  color: "#242528",
  background: "white",
  boxShadow: "0 12px 48px rgba(0,0,0,.2)",
} as const;

function useModal() {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return dialog;
}

function Failure({ error, retry, dismiss }: ReturnType<typeof useLogout>) {
  const dialog = useModal();
  const title = useId();
  const message = useId();
  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      aria-describedby={message}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      style={modalStyle}
    >
      <h2 id={title} style={{ margin: 0, fontSize: 19 }}>
        退出登录失败
      </h2>
      <p
        role="alert"
        id={message}
        style={{ margin: "12px 0 20px", lineHeight: 1.65, fontSize: 15 }}
      >
        {error}
      </p>
      <footer style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 12 }}>
        <Button variant="secondary" style={{ minHeight: 44 }} onClick={dismiss}>
          关闭提示
        </Button>
        <Button style={{ minHeight: 44 }} onClick={retry}>
          重试退出
        </Button>
      </footer>
    </dialog>
  );
}

export function LogoutNotice() {
  const status = useLogout();
  if (status.error) return <Failure {...status} />;
  return status.pending ? <Pending /> : null;
}
