"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { ArrowDownUp, Check, Sparkles, Undo2 } from "lucide-react";
import { FindContext, type Match } from "./answer";
import { Avatar } from "./match-card";
import { opener } from "./replies";

/*
 * 一个人的详情：不用卡片，用一根线把“能帮你 → 在找 → 在做 → 开场白”串起来。
 * 电脑上左边是这个人、右边是线；手机上是一列，线从头像往下接。
 * 换备选、打招呼后能撤销，这两个交互沿用 AffectUI Smart Recommendation 的做法。
 */
export function PersonPick({ options }: { options: Match[] }) {
  const { greeted, greet, ungreet, open } = useContext(FindContext);
  const [chosen, setChosen] = useState(0);
  const [menu, setMenu] = useState(false);
  const match = options[chosen] ?? options[0];
  const { data, why } = match;
  const done = greeted.includes(data.id);
  const root = useRef<HTMLElement>(null);

  // 对话默认滚到最底下。屏幕装不下时退回到头像，不然先看到的是后半截。
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const el = root.current;
      const scroller = el?.closest(".tp-scroll");
      if (!el || !scroller) return;
      const above = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
      if (above < 0) scroller.scrollBy({ top: above, behavior: "smooth" });
    }, 900);
    return () => window.clearTimeout(timer);
  }, []);

  const rows: [string, React.ReactNode][] = [
    ["能帮你", why || data.offers?.[0]],
    ...(data.seeking ? ([["在找", data.seeking]] as [string, string][]) : []),
    ...(data.story
      ? ([
          [
            "在做",
            <>
              {data.story.title}。<span>{data.story.text}</span>
            </>,
          ],
        ] as [string, React.ReactNode][])
      : []),
    ["开场白", <q key="q">{opener(match)}</q>],
  ];

  return (
    <section ref={root} className="tp-pick" aria-label={`推荐认识 ${data.name}`}>
      <p className="tp-pick-eyebrow">
        <Sparkles aria-hidden />
        推荐你认识
        {chosen > 0 && <em>备选</em>}
      </p>

      <div key={data.id} className="tp-pick-who">
        <Avatar data={data} size={52} />
        <span className="tp-pick-text">
          <b>{data.name}</b>
          <small>{data.role}</small>
          <span className="tp-pick-tags">
            {data.tags.slice(0, 4).map((t) => (
              <i key={t}>{t}</i>
            ))}
          </span>
        </span>
      </div>

      <ol key={`${data.id}-trail`} className="tp-pick-trail">
        {rows.map(([title, body]) => (
          <li key={title}>
            <h4>{title}</h4>
            <p>{body}</p>
          </li>
        ))}
      </ol>

      <div className="tp-pick-acts">
        {done ? (
          <>
            <span className="tp-pick-done" role="status">
              <Check aria-hidden />
              招呼发过去了（演示）
            </span>
            <button type="button" className="tp-pick-btn" onClick={() => ungreet(data.id)}>
              <Undo2 aria-hidden />
              撤销
            </button>
          </>
        ) : (
          <button
            type="button"
            className="tp-pick-btn tp-pick-primary"
            onClick={() => {
              setMenu(false);
              greet(data.id);
            }}
          >
            打个招呼
          </button>
        )}
        {options.length > 1 && !done && (
          <span className="tp-pick-alt">
            <button
              type="button"
              className="tp-pick-btn"
              aria-haspopup="menu"
              aria-expanded={menu}
              onClick={() => setMenu((m) => !m)}
            >
              <ArrowDownUp aria-hidden />
              换一个
            </button>
            {menu && (
              <span className="tp-pick-menu" role="menu">
                {options.map((o, i) => (
                  <button
                    key={o.data.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={i === chosen}
                    onClick={() => {
                      setChosen(i);
                      setMenu(false);
                    }}
                  >
                    <Avatar data={o.data} size={24} />
                    <b>{o.data.name}</b>
                    <span>{o.data.role}</span>
                  </button>
                ))}
              </span>
            )}
          </span>
        )}
        <button type="button" className="tp-pick-link" onClick={() => open(match)}>
          完整画像
        </button>
      </div>
    </section>
  );
}
