"use client";

import { posterBackground } from "@jiaoji/api-client";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

const WIDTH = 1080;
const HEIGHT = 1920;

/** 把页面上的海报 SVG 画成 PNG */
async function toPng(svg: SVGSVGElement) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("width", String(WIDTH));
  copy.setAttribute("height", String(HEIGHT));
  // SVG 作为图片解码时不会加载外部资源，导出前把背景嵌进 SVG。
  const background = copy.querySelector("image");
  const href = background?.getAttribute("href");
  if (background && href) {
    const blob = await posterBackground(href);
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    background.setAttribute("href", data);
  }
  const source = new XMLSerializer().serializeToString(copy);
  const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    canvas.getContext("2d")!.drawImage(image, 0, 0, WIDTH, HEIGHT);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** children 是一张 <Poster>。打开后生成图片：电脑上点下载，手机上长按保存 */
function usePosterDownload() {
  const dialog = useRef<HTMLDialogElement>(null);
  const source = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState("");
  const [failed, setFailed] = useState(false);

  async function open() {
    setImage("");
    setFailed(false);
    dialog.current?.showModal();
    const svg = source.current?.querySelector("svg");
    if (!svg) return setFailed(true);
    try {
      setImage(await toPng(svg));
    } catch {
      setFailed(true);
    }
  }
  return { dialog, source, open, image, failed };
}

type PosterDialogProps = {
  title: string;
  label?: string;
  className?: string;
  children: ReactNode;
};

export function PosterDialog({
  title,
  label = "分享海报",
  className,
  children,
}: PosterDialogProps) {
  const { dialog, source, open, image, failed } = usePosterDownload();
  return (
    <>
      <button type="button" className={className} onClick={open}>
        {label}
      </button>
      <div ref={source} hidden>
        {children}
      </div>
      <dialog ref={dialog} className="ev-poster-dialog" aria-label="活动海报">
        {image ? (
          // 浏览器生成的 data URL，用不上图片优化
          <img src={image} alt={`${title}的海报`} />
        ) : (
          <p role="status">{failed ? "图片生成失败，可以直接截屏保存海报" : "正在生成图片…"}</p>
        )}
        <div className="ev-dialog-row">
          <button type="button" className="ev-ghost" onClick={() => dialog.current?.close()}>
            关闭
          </button>
          {image && (
            <a className="ev-primary" href={image} download={`${title || "活动"}-海报.png`}>
              下载图片
            </a>
          )}
        </div>
        {image && <p className="ev-hint">手机上也可以长按图片保存</p>}
      </dialog>
    </>
  );
}
