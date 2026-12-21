"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { motion } from "motion/react";
import { CornerDownRight } from "lucide-react";
import { Avatar } from "./match-card";
import { PeopleCycle } from "./people-cycle";
import { PersonPick } from "./person-pick";
import type { ProfileData } from "./profile-data";

/* AI 的一次回答：先说一句话，说完带出一个组件（卡片流，或者一个人的详情）。 */

export type Match = { data: ProfileData; why: string };

export type Reply = {
  text: string;
  /** 好几个人：卡片流 */
  people?: Match[];
  /** 一个人的详情；第一个是推荐的，后面是可以换的 */
  pick?: Match[];
  /** 可以接着问的 */
  next?: string[];
};

export const FindContext = createContext<{
  /** 最新一次推荐的编号。更早的推荐收成一行 */
  latest: number;
  greeted: string[];
  greet: (id: string) => void;
  ungreet: (id: string) => void;
  open: (match: Match) => void;
  ask: (text: string) => void;
}>({ latest: 0, greeted: [], greet: () => {}, ungreet: () => {}, open: () => {}, ask: () => {} });

export function Answer({ reply, round }: { reply: Reply; round?: number }) {
  const { latest, open, ask } = useContext(FindContext);
  const typed = useTyped(reply.text.length);
  const done = typed >= reply.text.length;

  // 有了新的推荐，旧的组件收起来，只留一行名字
  if (round !== undefined && round < latest) {
    const mentioned = reply.people ?? reply.pick?.slice(0, 1) ?? [];
    return (
      <p className="tp-past">
        <span>
          {mentioned.slice(0, 4).map((m) => (
            <Avatar key={m.data.id} data={m.data} size={20} />
          ))}
        </span>
        刚才提过 {mentioned.map((m) => m.data.name).join("、")}
      </p>
    );
  }

  return (
    <div className="tp-reply" aria-busy={!done}>
      <p>
        {[...reply.text.slice(0, typed)].map((char, i) => (
          <span key={i} className="tp-ch">
            {char}
          </span>
        ))}
      </p>
      {done && (reply.people || reply.pick) && (
        <motion.div
          className="tp-widget"
          data-wide={reply.pick ? "" : undefined}
          initial={{ opacity: 0, y: 22, scale: 0.96, filter: "blur(10px)" }}
          animate={{
            opacity: 1,
            y: 0,
            scale: 1,
            filter: "blur(0px)",
            transitionEnd: { filter: "none" },
          }}
          transition={{ delay: 0.15, duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        >
          {reply.people ? (
            <PeopleCycle people={reply.people} onOpen={open} />
          ) : (
            <PersonPick options={reply.pick!} />
          )}
        </motion.div>
      )}
      {done && reply.next && (
        <div className="tp-next">
          {reply.next.map((text) => (
            <button key={text} type="button" onClick={() => ask(text)}>
              <CornerDownRight aria-hidden />
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** 一个字一个字往外冒。开了“减少动态效果”就直接给全文。 */
function useTyped(total: number) {
  const [typed, setTyped] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? total
      : 0,
  );
  useEffect(() => {
    if (typed >= total) return;
    const timer = window.setTimeout(() => setTyped((n) => n + 1), 32);
    return () => window.clearTimeout(timer);
  }, [typed, total]);
  return typed;
}
