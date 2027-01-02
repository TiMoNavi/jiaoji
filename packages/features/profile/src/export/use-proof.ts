"use client";
import { useEffect, useRef, useState } from "react";
import type { ShareSource } from "../publication";
import { prepareCardImage, saveCardImage, type Proof, type Surface } from "../save-card";
import type { ShareChoices } from "./options";

type Result = "saved" | "native" | "expired";
export type ProofProps = {
  source: ShareSource;
  initial: ShareChoices;
  close: () => void;
  complete: (result: Result) => void;
};

const errors = {
  photo: "有照片未能读取，请检查网络后重试。",
  image: "长图未能完整生成，请用系统浏览器打开后重试。",
  timeout: "生成或核对用时过长，请稍后重试。",
  failed: "暂时无法分享，请检查网络或核对联系方式后重试。",
  unavailable: "手机暂时无法直接分享，请先保存长图再发给对方。",
  cancelled: "已取消分享。",
};

type Preview = Proof & { url: string };
type State = {
  preview?: Preview;
  read?: boolean;
  error?: keyof typeof errors;
  busy?: "prepare" | "save";
};

function useLifetime() {
  const active = useRef<AbortController | null>(null);
  const [state, setState] = useState<State>({});
  const [surface, display] = useState<Surface>();
  const url = state.preview?.url;
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  useEffect(() => {
    const reset = () => {
      active.current?.abort();
      active.current = null;
      setState({});
      display(undefined);
    };
    window.addEventListener("jiaoji-account", reset);
    window.addEventListener("pagehide", reset);
    return () => {
      active.current?.abort();
      active.current = null;
      window.removeEventListener("jiaoji-account", reset);
      window.removeEventListener("pagehide", reset);
    };
  }, []);
  return { active, state, setState, surface, display };
}

function start(active: React.RefObject<AbortController | null>, timeout: () => void) {
  const request = new AbortController();
  active.current = request;
  const timer = window.setTimeout(() => {
    if (active.current !== request) return;
    request.abort();
    active.current = null;
    timeout();
  }, 45000);
  return {
    signal: request.signal,
    stop: () => {
      window.clearTimeout(timer);
      if (active.current === request) active.current = null;
    },
  };
}

export function useProof({ source, initial, complete }: ProofProps) {
  const [choices, select] = useState(initial);
  const { active, state, setState, surface, display } = useLifetime();
  const change = (value: ShareChoices) => {
    if (active.current) return;
    setState({});
    select(value);
  };
  async function perform(native = false) {
    if (active.current) return;
    const { preview, read } = state;
    if (preview && !read) return;
    const { signal, stop } = start(active, () => {
      setState({ error: "timeout" });
      display(undefined);
    });
    setState({ preview, read, busy: preview ? "save" : "prepare" });
    try {
      const result = preview
        ? await saveCardImage(preview, native, signal)
        : await prepareCardImage(source, choices, display, signal);
      if (signal.aborted) return;
      if (typeof result !== "string")
        setState({ preview: { ...result, url: URL.createObjectURL(result.file) } });
      else if (result === "expired" || result === "saved" || result === "native") complete(result);
      else setState({ preview, read, error: result });
    } catch {
      if (!signal.aborted) setState({ error: "failed" });
    } finally {
      if (!signal.aborted) display(undefined);
      stop();
    }
  }
  const message = state.error ? errors[state.error] : "";
  const read = () => setState((value) => ({ ...value, read: true }));
  const broken = () => setState({ error: "image" });
  return { choices, change, surface, perform, message, state, read, broken };
}
