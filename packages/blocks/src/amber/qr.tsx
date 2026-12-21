"use client";

import { useRef, useState } from "react";
import { AmberIcon } from "./sections";
import type { AmberContact } from "./types";

/**
 * 二维码列表 + 点开放大的弹窗（template.js 的 qrItem 和 #qr-preview）。
 * 二维码图片由联系方式服务按访问者的权限给出，这里只负责显示；推荐链路读不到它（D23）。
 */
export function QrList({ codes }: { codes: AmberContact["qrCodes"] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState<AmberContact["qrCodes"][number] | null>(null);
  return (
    <>
      <ul className="qr-list">
        {codes.map((code, i) => (
          <li key={`${code.title}-${i}`}>
            <span className="qr-label">{code.title}</span>
            <button
              type="button"
              className="qr-button"
              title={`查看 ${code.title} 二维码`}
              aria-label={`查看 ${code.title} 二维码`}
              aria-haspopup="dialog"
              onClick={() => {
                setActive(code);
                dialog.current?.showModal();
              }}
            >
              <img
                className="qr-image"
                src={code.image.src}
                alt={code.image.alt ?? ""}
                loading="lazy"
                decoding="async"
              />
            </button>
          </li>
        ))}
      </ul>
      <dialog id="qr-preview" ref={dialog} aria-labelledby="qr-preview-title">
        <form method="dialog">
          <div className="dialog-header">
            <h2 id="qr-preview-title">{active?.title}</h2>
            <button className="icon-button" aria-label="关闭二维码" title="关闭二维码" autoFocus>
              <AmberIcon name="close" />
            </button>
          </div>
          {active ? (
            <img className="qr-preview-image" src={active.image.src} alt={active.image.alt ?? ""} />
          ) : null}
        </form>
      </dialog>
    </>
  );
}
