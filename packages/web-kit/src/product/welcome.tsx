"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SkyButton, SkyEdge, SkyImage, skyStyle } from "../sky";
import "../sky/sky.css";
import "./welcome.css";

const seenKey = "jiaoji:welcome:v1";
const slides = [
  {
    scene: "world-home",
    colors: ["#a9c6ff", "#d3cfff", "#ffe6f3"],
    heading: ["一场活动，", "从报名到回顾"],
    copy: "报名、签到、组队、投票都在一个地方，现在该做什么一眼就知道。",
  },
  {
    scene: "pose-card",
    colors: ["#ffb9d8", "#ffd9ea", "#f5f3ff"],
    heading: ["聊几句，", "生成你的说明书"],
    copy: "AI 边聊边帮你写，别人一眼看懂你是谁、能做什么。",
  },
  {
    scene: "pose-find",
    colors: ["#a996ff", "#d3c6ff", "#f5f3ff"],
    heading: ["说说你在找谁，", "AI 从本场帮你找"],
    copy: "它会告诉你为什么是这个人，认不认识由你们决定。",
  },
] as const;

function firstVisit() {
  // 带回跳、名单、板块或活动锚点的链接应直接到达目的地。
  if (location.hash || location.search || !window.HTMLDialogElement?.prototype.showModal)
    return false;
  for (const key of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[key];
      if (storage.getItem(seenKey)) return false;
      storage.setItem(seenKey, "1");
      return true;
    } catch {
      // 隐私模式下无法记住时，优先让用户继续使用原页面。
    }
  }
  return false;
}

function Artwork({ slide }: { slide: (typeof slides)[number] }) {
  const style = skyStyle({ scene: slide.scene, colors: [...slide.colors] });
  return (
    <div className="welcome-art sky-surface" style={style}>
      <SkyImage name="extra-puff" className="sky-float welcome-puff" />
      <SkyImage name="extra-puff" className="sky-float welcome-wisp" />
      <SkyImage
        key={slide.scene}
        name={slide.scene}
        eager
        className={`sky-float welcome-${slide.scene}`}
      />
      <SkyEdge />
    </div>
  );
}

function SlideNumber({ page }: { page: number }) {
  return (
    <span role="img" aria-label={`第 ${page + 1} 屏，共 ${slides.length} 屏`}>
      {slides.map(({ scene }, index) => (
        <i key={scene} data-active={page === index} />
      ))}
    </span>
  );
}

function Introduction({ dismiss }: { dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, turn] = useState(0);
  const slide = slides[page]!;
  const close = () => dialog.current?.close();
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="sky-welcome sky-motion"
      aria-labelledby="welcome-title"
      onClose={dismiss}
    >
      <div className="welcome-layout">
        <Artwork slide={slide} />
        <div className="welcome-copy">
          <div aria-live="polite" aria-atomic="true">
            <h1 id="welcome-title">
              {slide.heading[0]}
              <br />
              {slide.heading[1]}
            </h1>
            <p>{slide.copy}</p>
          </div>
          <div className="welcome-next">
            <SlideNumber page={page} />
            <SkyButton onClick={page + 1 < slides.length ? () => turn(page + 1) : close}>
              {page + 1 < slides.length ? "下一步" : "开始"}
            </SkyButton>
          </div>
        </div>
        <button type="button" className="sky-press welcome-skip" onClick={close}>
          跳过
        </button>
      </div>
    </dialog>
  );
}

/** 只挂载在入口页面，结束后留在原地址，不干预登录与报名。 */
export function Welcome() {
  const [open, show] = useState(false);
  useEffect(() => {
    if (firstVisit()) show(true);
  }, []);
  return open ? <Introduction dismiss={() => show(false)} /> : null;
}
