"use client";

import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";

export const Icon = ({
  icon,
  size = 16,
  stroke = 1.9,
  color = "currentColor",
}: {
  icon: IconSvgElement;
  size?: number;
  stroke?: number;
  color?: string;
}) => <HugeiconsIcon icon={icon} size={size} strokeWidth={stroke} color={color} aria-hidden />;

/** Small flags as drawings – the same on every system, also where flag emoji don't show */
/** Small flags for the language menus – drawn, since flag emoji look different on every system */
export const Flag = ({ code }: { code: "gb" | "de" | "fr" | "es" }) => (
  <svg className="ui-as-flag" viewBox="0 0 20 14" aria-hidden="true">
    {code === "de" && (
      <>
        <rect width="20" height="4.67" fill="#1f1f1f" />
        <rect y="4.67" width="20" height="4.67" fill="#dd0000" />
        <rect y="9.33" width="20" height="4.67" fill="#ffce00" />
      </>
    )}
    {code === "fr" && (
      <>
        <rect width="6.67" height="14" fill="#002395" />
        <rect x="6.67" width="6.67" height="14" fill="#ffffff" />
        <rect x="13.33" width="6.67" height="14" fill="#ed2939" />
      </>
    )}
    {code === "es" && (
      <>
        <rect width="20" height="14" fill="#aa151b" />
        <rect y="3.5" width="20" height="7" fill="#f1bf00" />
      </>
    )}
    {code === "gb" && (
      <>
        <rect width="20" height="14" fill="#012169" />
        <path d="M0 0 20 14M20 0 0 14" stroke="#ffffff" strokeWidth="2.8" />
        <path d="M0 0 20 14M20 0 0 14" stroke="#c8102e" strokeWidth="1" />
        <path d="M10 0v14M0 7h20" stroke="#ffffff" strokeWidth="4.2" />
        <path d="M10 0v14M0 7h20" stroke="#c8102e" strokeWidth="2.4" />
      </>
    )}
  </svg>
);
