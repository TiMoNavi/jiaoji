"use client";

import { useId, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { AmberIcon } from "./sections/elements";
import type { AmberContact } from "./types";

type Code = AmberContact["qrCodes"][number];
type VisibleCode = Extract<Code, { image: unknown }>;

function LockedCode({ code }: { code: Exclude<Code, VisibleCode> }) {
  return (
    <button
      type="button"
      className="qr-button qr-locked"
      aria-label={code.title + "，同意后可看"}
      onClick={code.locked}
    >
      <span className="qr-image" aria-hidden />
      <LockKeyhole aria-hidden size={22} />
    </button>
  );
}

function QrItem({ code, open }: { code: Code; open: () => void }) {
  const label = code.title.endsWith("二维码") ? code.title : code.title + "二维码";
  return (
    <li>
      <span className="qr-label">{code.title}</span>
      {"locked" in code ? (
        <LockedCode code={code} />
      ) : (
        <button
          type="button"
          className="qr-button"
          aria-label={"放大" + label}
          aria-haspopup="dialog"
          onClick={open}
        >
          <img
            key={code.image.src}
            className="qr-image"
            src={code.image.src}
            alt={code.image.alt ?? ""}
            onError={code.failed}
            loading="lazy"
            decoding="async"
          />
        </button>
      )}
    </li>
  );
}

function Preview({ code, close }: { code: VisibleCode; close: () => void }) {
  const id = useId();
  return (
    <dialog id="qr-preview" ref={openPreview} onClose={close} aria-labelledby={id}>
      <form method="dialog">
        <div className="dialog-header">
          <h2 id={id}>{code.title}</h2>
          <button className="icon-button" aria-label="关闭二维码" title="关闭二维码" autoFocus>
            <AmberIcon name="close" />
          </button>
        </div>
        <img
          key={code.image.src}
          className="qr-preview-image"
          src={code.image.src}
          alt={code.image.alt ?? ""}
          onError={code.failed}
        />
      </form>
    </dialog>
  );
}

function openPreview(node: HTMLDialogElement | null) {
  if (node && !node.open) node.showModal();
}

const selectionKey = (code: Code, index: number) => code.kind ?? index + "/" + code.title;

/** 只记录种类。列表重排时重新按当前授权定位，撤权时连弹层一起卸载。 */
export function QrList({ codes }: { codes: AmberContact["qrCodes"] }) {
  const [selected, select] = useState<string>();
  const code = codes.find((item, index) => selectionKey(item, index) === selected);
  const current = code && "image" in code ? code : undefined;
  if (selected && !current) select(undefined);
  return (
    <>
      <ul className="qr-list">
        {codes.map((item, index) => (
          <QrItem
            key={selectionKey(item, index)}
            code={item}
            open={() => select(selectionKey(item, index))}
          />
        ))}
      </ul>
      {current && <Preview code={current} close={() => select(undefined)} />}
    </>
  );
}
