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
    <main className="tp-full entry-transition">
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
