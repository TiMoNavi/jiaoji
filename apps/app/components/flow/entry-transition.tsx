import { Cloud, SkyImage } from "@jiaoji/web-kit/sky";
import type { ReactNode } from "react";
import "./entry-transition.css";

type EntryProps = {
  title: string;
  detail: string;
  error?: boolean;
  children?: ReactNode;
};

export function EntryTransition({ title, detail, error, children }: EntryProps) {
  return (
    <main className="tp-full entry-transition sky-surface">
      <div className="entry-illustration" aria-hidden="true">
        <SkyImage name="extra-puff" className="sky-float" />
        <Cloud pose={error ? "find" : "hi"} eager className="sky-float" />
        <SkyImage name="extra-puff" className="sky-float" />
      </div>
      <div className="entry-message">
        <a href="/" aria-label="交集首页" className="entry-brand">
          <img width="96" height="36" src="/brand.svg" alt="交集" />
        </a>
        <div role={error ? "alert" : "status"}>
          <h1>{title}</h1>
          <p>{detail}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
