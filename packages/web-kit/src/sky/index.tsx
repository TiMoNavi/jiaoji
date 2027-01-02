import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { artworkFor, type EventArtwork } from "@jiaoji/schema";
import { SkyImage } from "./image";

export { artURL, blockProp, phaseProp, skyStyle } from "./art";
export { SkyImage } from "./image";

type Pose = "hi" | "write" | "find" | "sleep" | "cheer" | "card";
type Decoration = { className?: string; eager?: boolean };

export function PropIcon({ name, className = "", ...rest }: Decoration & { name: string }) {
  return <SkyImage name={`props-${name}`} className={`sky-prop ${className}`} {...rest} />;
}

export function Cloud({ pose, className = "", ...rest }: Decoration & { pose: Pose }) {
  return <SkyImage name={`pose-${pose}`} className={`sky-cloud ${className}`} {...rest} />;
}

export function Island({
  art = artworkFor(),
  className = "",
  ...rest
}: Decoration & { art?: EventArtwork }) {
  return <SkyImage name={art.scene} className={`sky-scene ${className}`} {...rest} />;
}

export function SkyEdge() {
  return (
    <svg className="sky-edge" viewBox="0 0 390 76" preserveAspectRatio="none" aria-hidden="true">
      <path
        fill="currentColor"
        d="M0 33Q22 8 55 28Q96-7 137 23Q173 4 202 28Q236-3 278 23Q313 5 340 28Q365 11 390 34V76H0Z"
      />
    </svg>
  );
}

type StateProps = {
  pose?: Pose;
  children: ReactNode;
  className?: string;
  compact?: boolean;
  role?: "status" | "alert";
};

export function CloudState({
  pose = "sleep",
  children,
  compact,
  role,
  className = "",
}: StateProps) {
  return (
    <div className={`sky-state ${className}`} data-compact={compact || undefined} role={role}>
      <Cloud pose={pose} className="sky-float" />
      <div className="sky-state-copy">{children}</div>
    </div>
  );
}

export function SkyButton({
  className = "",
  type = "button",
  ...props
}: ComponentPropsWithoutRef<"button">) {
  return <button type={type} className={`sky-button ${className}`} {...props} />;
}

export function SkyCard({ className = "", ...props }: ComponentPropsWithoutRef<"section">) {
  return <section className={`sky-card ${className}`} {...props} />;
}

/** 页面负责实际入口和权限，子项直接用原来的 a 或 button。 */
export function SkyNav({ className = "", children, ...props }: ComponentPropsWithoutRef<"nav">) {
  return (
    <nav {...props} className={`sky-nav ${className}`}>
      <span className="sky-brand" aria-hidden="true">
        <Cloud pose="hi" />
        交集
      </span>
      {children}
    </nav>
  );
}
