"use client";

/** 点开图片看大图：可以左右翻，点空白处或按 Esc 关掉。 */
import { type ReactNode, useEffect, useRef } from "react";

type LightboxProps = {
  /** 图片地址；为空数组时不显示 */
  images: string[];
  index: number;
  onIndex: (next: number) => void;
  onClose: () => void;
  children?: ReactNode;
};

function useLightbox({ images, index, onIndex }: LightboxProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const open = images.length > 0;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") onIndex((index + 1) % images.length);
      if (event.key === "ArrowLeft") onIndex((index - 1 + images.length) % images.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, index, images.length, onIndex]);
  return { dialog, open };
}

function LightboxNavigation({ images, index, onIndex }: LightboxProps) {
  if (images.length <= 1) return null;
  return (
    <>
      <button
        type="button"
        className="ev-lightbox-nav"
        data-side="prev"
        aria-label="上一张"
        onClick={() => onIndex((index - 1 + images.length) % images.length)}
      >
        ‹
      </button>
      <button
        type="button"
        className="ev-lightbox-nav"
        data-side="next"
        aria-label="下一张"
        onClick={() => onIndex((index + 1) % images.length)}
      >
        ›
      </button>
      <p className="ev-lightbox-count">
        {index + 1} / {images.length}
      </p>
    </>
  );
}

export function Lightbox(props: LightboxProps) {
  const { images, index, onClose } = props;
  const { dialog, open } = useLightbox(props);
  return (
    <dialog
      ref={dialog}
      className="ev-lightbox"
      aria-label="查看大图"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current?.close()}
    >
      {open && (
        <>
          <img src={images[index]} alt={`第 ${index + 1} 张，共 ${images.length} 张`} />
          <button
            type="button"
            className="ev-lightbox-close"
            aria-label="关闭"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
          <LightboxNavigation {...props} />
          {props.children}
        </>
      )}
    </dialog>
  );
}
