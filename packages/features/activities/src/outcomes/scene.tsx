import { Cloud } from "@jiaoji/web-kit/sky";
import type { ReactNode } from "react";
import "./scene.css";

type Props = {
  art: ReactNode;
  palette: "mint" | "peach" | "lilac";
  title: string;
  note: ReactNode;
  children: ReactNode;
  page?: boolean;
  ticket?: boolean;
  code?: string;
};

function Home({ code, page }: { code?: string; page: boolean }) {
  const destination = code ? "/e/" + encodeURIComponent(code) : "/events";
  const label = !code ? "去我的活动" : page ? "进入活动主页" : "返回活动主页";
  return (
    <a href={destination} className="jr-return sky-press" data-primary={page}>
      {label}
      <span aria-hidden="true">→</span>
    </a>
  );
}

// 现场页给出实际活动入口，管理端不显示参加者的返回链接。
export function Scene({
  art,
  palette,
  title,
  note,
  children,
  page = false,
  ticket = false,
  code,
}: Props) {
  const Title = page ? "h1" : "h2";
  return (
    <div className="jr-scene" data-page={page}>
      <section className="jr-frame" data-palette={palette} data-ticket={ticket}>
        <div className="jr-hero">
          <div className="jr-celebrate">
            <Cloud pose="cheer" className="sky-float" />
            {art}
          </div>
          <Title className="jr-title">{title}</Title>
          <p className="jr-note">{note}</p>
        </div>
        <div className="jr-paper">
          {children}
          {code !== undefined && <Home code={code} page={page} />}
        </div>
      </section>
    </div>
  );
}
