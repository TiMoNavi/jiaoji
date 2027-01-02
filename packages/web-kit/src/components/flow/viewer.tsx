"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

export type Picture = { url: string; name: string };

type ViewerProps = {
  pictures: Picture[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
};

function useViewerKeys({ index, onIndex, onClose }: ViewerProps, count: number) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (count > 1 && e.key === "ArrowRight") onIndex((index + 1) % count);
      if (count > 1 && e.key === "ArrowLeft") onIndex((index - 1 + count) % count);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [index, count, onClose, onIndex]);
}

function navigation({ index, onIndex }: ViewerProps, count: number) {
  return (
    <>
      <button
        type="button"
        className="tp-viewer-go"
        data-side="prev"
        aria-label="上一张"
        onClick={(e) => (e.stopPropagation(), onIndex((index - 1 + count) % count))}
      >
        <ChevronLeft aria-hidden />
      </button>
      <button
        type="button"
        className="tp-viewer-go"
        data-side="next"
        aria-label="下一张"
        onClick={(e) => (e.stopPropagation(), onIndex((index + 1) % count))}
      >
        <ChevronRight aria-hidden />
      </button>
    </>
  );
}

/** 看大图。几张图时可以左右翻，Esc 关掉。盖在整个页面上，所以挂到 body。 */
export function Viewer(props: ViewerProps) {
  const { pictures, index, onClose } = props;
  const count = pictures.length;
  useViewerKeys(props, count);

  const picture = pictures[index];
  if (!picture) return null;
  return createPortal(
    <div
      className="tp-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={`查看 ${picture.name}`}
      onClick={onClose}
    >
      <button type="button" className="tp-viewer-close" aria-label="关闭" onClick={onClose}>
        <X aria-hidden />
      </button>
      <figure onClick={(e) => e.stopPropagation()}>
        {/* 原生 img 用于本机临时预览。 */}
        <img src={picture.url} alt={picture.name} />
        <figcaption>
          {picture.name}
          {count > 1 && ` · ${index + 1} / ${count}`}
        </figcaption>
      </figure>
      {count > 1 && navigation(props, count)}
    </div>,
    document.body,
  );
}
