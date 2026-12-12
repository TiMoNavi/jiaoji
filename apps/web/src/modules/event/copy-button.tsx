"use client";

import { useState } from "react";

export function CopyButton({
  value,
  label = "复制",
  className = "ev-ghost",
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [result, setResult] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setResult("已复制");
    } catch {
      setResult("请长按复制");
    }
    setTimeout(() => setResult(""), 1600);
  }

  return (
    <button type="button" className={className} onClick={copy}>
      {result || label}
    </button>
  );
}
