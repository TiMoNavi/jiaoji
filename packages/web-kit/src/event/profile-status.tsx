"use client";

import { FileText } from "lucide-react";
import { useState } from "react";

/** 未公开画像只展示状态，不读取或泄露画像内容。 */
export function ProfileStatusMark() {
  const [open, setOpen] = useState(false);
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
