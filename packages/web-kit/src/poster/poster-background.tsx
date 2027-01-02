"use client";

import { useEffect, useRef, useState } from "react";
import type { OwnedEvent } from "@jiaoji/schema";
import { api, errorText } from "@jiaoji/api-client";
import { prepareImage } from "./prepare-image";

function useBackgroundSelection() {
  // undefined 沿用原背景，null 恢复默认，Blob 是尚未保存的新图。
  const [change, setChange] = useState<Blob | null>();
  const [url, setUrl] = useState<string>();
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);
  useEffect(() => {
    if (!change) return;
    const next = URL.createObjectURL(change);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [change]);

  async function select(file: File) {
    const request = ++version.current;
    setProcessing(true);
    setError("");
    try {
      const { blob } = await prepareImage(file);
      if (request === version.current) setChange(blob);
    } catch (failure) {
      if (request === version.current) setError(errorText(failure));
    } finally {
      if (request === version.current) setProcessing(false);
    }
  }

  function reset(next?: null) {
    ++version.current;
    setChange(next);
    setError("");
    setProcessing(false);
  }
  return { change, url, processing, error, setError, select, reset };
}

export function usePosterBackground() {
  const { change, url, processing, error, setError, select, reset } = useBackgroundSelection();
  async function save(event: OwnedEvent) {
    if (change === undefined) return event;
    try {
      const saved = await api<OwnedEvent>(
        `/events/${event.id}/poster`,
        change ? "POST" : "DELETE",
        change ?? undefined,
      );
      reset();
      return saved;
    } catch (failure) {
      setError(errorText(failure));
      throw failure;
    }
  }

  return {
    processing,
    error,
    select,
    save,
    reset,
    dirty: change !== undefined,
    preview: change === undefined ? undefined : change ? url : null,
  };
}

type BackgroundProps = {
  background: ReturnType<typeof usePosterBackground>;
  hasImage: boolean;
  disabled: boolean;
  onSave?: () => void;
  localOnly?: boolean;
};

function BackgroundActions({ background, hasImage, disabled: busy, onSave }: BackgroundProps) {
  return (
    <>
      {background.dirty ? (
        <>
          <button
            type="button"
            className="ev-ghost"
            disabled={busy}
            onClick={() => background.reset()}
          >
            取消
          </button>
          {onSave && (
            <button type="button" className="ev-primary" disabled={busy} onClick={onSave}>
              保存背景
            </button>
          )}
        </>
      ) : (
        hasImage && (
          <button
            type="button"
            className="ev-ghost"
            disabled={busy}
            onClick={() => background.reset(null)}
          >
            恢复默认
          </button>
        )
      )}
    </>
  );
}

function BackgroundNotice({ background, onSave, localOnly }: BackgroundProps) {
  if (localOnly && !background.error)
    return <p className="ec-note">背景仅用于这次导出。请勿上传联系方式或未经同意的肖像。</p>;
  return (
    <>
      {background.error ? (
        <p role="alert" className="ev-error">
          {background.error}
        </p>
      ) : (
        <p className="ec-note">
          {background.dirty
            ? onSave
              ? "保存后，分享海报将使用此背景"
              : "背景将随活动一起保存"
            : "建议使用 9:16 竖图，图片会居中裁剪"}
        </p>
      )}
    </>
  );
}

export function PosterBackground(props: BackgroundProps) {
  const { background, hasImage, disabled } = props;
  const picker = useRef<HTMLInputElement>(null);
  const busy = disabled || background.processing;
  return (
    <div className="ec-background">
      <input
        type="file"
        ref={picker}
        hidden
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void background.select(file);
          e.target.value = "";
        }}
      />
      <div>
        <button
          type="button"
          className="ev-ghost"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          {background.processing
            ? "处理图片中…"
            : hasImage || background.preview
              ? "更换背景图"
              : "上传背景图"}
        </button>
        <BackgroundActions {...props} disabled={busy} />
      </div>
      <BackgroundNotice {...props} />
    </div>
  );
}
