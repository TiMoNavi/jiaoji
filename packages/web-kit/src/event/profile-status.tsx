"use client";

import { FileText } from "lucide-react";
import { useState } from "react";

/** 未公开画像只展示状态，不读取或泄露画像内容。 */
export function ProfileStatusMark({ inline }: { inline?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  // 整行可打开简卡时，状态只作标记，避免在按钮里再放一个按钮。
  if (inline)
    return (
      <span title="暂无可见画像" style={{ display: "inline-flex", flexShrink: 0 }}>
        <FileText role="img" aria-label="暂无可见画像" size={15} color="#645b81" />
      </span>
    );
  return (
    <span className="profile-status-mark">
      <button
        type="button"
        aria-label="暂未提交画像"
        aria-expanded={open}
        title="暂未提交画像"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <FileText aria-hidden="true" />
        <i aria-hidden="true">!</i>
      </button>
      <span className="profile-status-tooltip" role="tooltip" data-open={open || undefined}>
        暂未提交画像
      </span>
    </span>
  );
}
