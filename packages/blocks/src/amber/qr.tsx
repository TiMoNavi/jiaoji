"use client";

import { useRef, useState } from "react";
import { AmberIcon } from "./sections/elements";
import type { AmberContact } from "./types";

type Code = AmberContact["qrCodes"][number];

function QrItem({ code, onOpen }: { code: Code; onOpen: (code: Code) => void }) {
  return (
    <li>
      <span className="qr-label">{code.title}</span>
      <button
        type="button"
        className="qr-button"
        title={`查看 ${code.title} 二维码`}
        aria-label={`查看 ${code.title} 二维码`}
        aria-haspopup="dialog"
        onClick={() => onOpen(code)}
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
  );
}

/**
 * 二维码列表 + 点开放大的弹窗（template.js 的 qrItem 和 #qr-preview）。
 * 二维码图片由联系方式服务按访问者的权限给出，这里只负责显示；推荐链路读不到它（D23）。
 */
export function QrList({ codes }: { codes: AmberContact["qrCodes"] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState<Code | null>(null);
  function showCode(code: Code) {
    setActive(code);
    dialog.current?.showModal();
  }
  return (
    <>
      <ul className="qr-list">
        {codes.map((code, i) => (
          <QrItem key={`${code.title}-${i}`} code={code} onOpen={showCode} />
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
