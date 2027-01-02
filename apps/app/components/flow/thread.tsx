"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { TextReveal } from "@jiaoji/web-kit/components/aui/text-reveal";
import { Cloud } from "@jiaoji/web-kit/components/flow/cloud";
import { Cloud as SkyCloud } from "@jiaoji/web-kit/sky";
import { Composer, FileThumb, type Attachment } from "@jiaoji/web-kit/components/flow/composer";

export type Item = { id: number; from: "me" | "ai" | "block" | "wide"; node: ReactNode };

/** 对话里的消息列表，以及按时间表演的脚本（原型里没有接真模型）。 */
export function useThread() {
  const [items, setItems] = useState<Item[]>([]);
  const count = useRef(0);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);

  const push = useCallback((from: Item["from"], node: ReactNode) => {
    const id = ++count.current;
    setItems((list) => [...list, { id, from, node }]);
    return id;
  }, []);
  const replace = useCallback(
    (id: number, node: ReactNode) =>
      setItems((list) => list.map((x) => (x.id === id ? { ...x, node } : x))),
    [],
  );
  const remove = useCallback(
    (id: number) => setItems((list) => list.filter((x) => x.id !== id)),
    [],
  );
  const later = useCallback((ms: number, run: () => void) => {
    timers.current.push(window.setTimeout(run, ms));
  }, []);
  const reset = useCallback(() => {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
    setItems([]);
  }, []);

  return { items, push, replace, remove, later, reset };
}

/** AI 说的话：逐字浮现。 */
export function Say({ text }: { text: string }) {
  return <TextReveal text={text} by="char" stagger={22} duration={500} className="tp-say" />;
}

/** 我发出去的话，带着附件。 */
export function Mine({ text, files }: { text: string; files: Attachment[] }) {
  return (
    <>
      {files.length > 0 && (
        <ul className="tp-files tp-files-sent">
          {files.map((f) => (
            <li key={f.id} data-kind={f.kind}>
              <FileThumb file={f} />
            </li>
          ))}
        </ul>
      )}
      {text && <p>{text}</p>}
    </>
  );
}

type ThreadProps = {
  title: string;
  skyPose?: "write" | "find";
  top?: ReactNode;
  items: Item[];
  /** 输入框上面飘过的开场白；不传就不显示 */
  phrases?: string[];
  /** 开场白位置上的其他东西，比如发布按钮 */
  extra?: ReactNode;
  placeholder: string;
  /** AI 正在回复 */
  busy?: boolean;
  readOnly?: boolean;
  instant?: boolean;
  followLatest?: boolean;
  onSend: (text: string, files: Attachment[], restoreText: () => void) => void;
};

function useChatScroll(instant: boolean, followLatest: boolean) {
  const scroller = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState("");

  // 内容长高（逐字、卡片展开）时跟着滚到底
  useEffect(() => {
    const el = scroller.current;
    const col = column.current;
    if (!el || !col || !followLatest) return;
    const follow = new ResizeObserver(() =>
      el.scrollTo({ top: el.scrollHeight, behavior: instant ? "instant" : "smooth" }),
    );
    follow.observe(col);
    return () => follow.disconnect();
  }, [instant, followLatest]);

  // 点一句开场白：填进输入框，让用户改完自己发。同一句只填一次。
  const fill = (phrase: string) => {
    setDraft((d) =>
      d.includes(phrase) ? d : d.trim() ? `${d.replace(/[，,。；\s]+$/, "")}，${phrase}` : phrase,
    );
    window.setTimeout(() => {
      const input = dock.current?.querySelector<HTMLTextAreaElement>(
        ".tp-composer textarea:not([aria-hidden])",
      );
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    }, 0);
  };
  return { scroller, column, dock, draft, setDraft, fill };
}

type ChatScroll = ReturnType<typeof useChatScroll>;

function messageRow(item: Item, instant: boolean, avatar: ReactNode) {
  const row = { className: "tp-msg", "data-from": item.from };
  const body = (
    <>
      {item.from === "ai" && avatar}
      <div className="tp-msg-body">{item.node}</div>
    </>
  );
  if (instant)
    return (
      <div key={item.id} {...row}>
        {body}
      </div>
    );
  return (
    <motion.div
      key={item.id}
      {...row}
      initial={{ opacity: 0, y: 16, filter: "blur(8px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      exit={{
        opacity: 0,
        height: 0,
        marginTop: -18,
        overflow: "hidden",
        transition: { duration: 0.4 },
      }}
      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
    >
      {body}
    </motion.div>
  );
}

function messageList(
  items: Item[],
  { scroller, column }: ChatScroll,
  instant: boolean,
  avatar: ReactNode,
) {
  const rows = items.map((item) => messageRow(item, instant, avatar));
  return (
    <div ref={scroller} className="tp-scroll">
      <div ref={column} className="tp-col" aria-live="polite">
        {instant ? rows : <AnimatePresence initial={false}>{rows}</AnimatePresence>}
      </div>
    </div>
  );
}

type ComposerOptions = Omit<ThreadProps, "title" | "top" | "items">;

function composerDock(
  { skyPose, phrases, extra, placeholder, busy, onSend }: ComposerOptions,
  { dock, draft, setDraft, fill }: ChatScroll,
) {
  return (
    <div ref={dock} className="tp-dock">
      <div className="tp-suggest">
        {extra}
        {phrases &&
          !busy &&
          (skyPose === "write" ? (
            <div className="tp-stream host-ideas">
              {phraseButtons(phrases, 0, draft, fill, true)}
            </div>
          ) : (
            <Phrases key={phrases[0]} options={phrases} draft={draft} onPick={fill} />
          ))}
      </div>
      <Composer
        value={draft}
        onChange={setDraft}
        placeholder={placeholder}
        busy={busy}
        onSend={(text, files) => {
          setDraft("");
          onSend(text, files, () => setDraft((latest) => latest || text));
        }}
      />
    </div>
  );
}

export function Thread({
  title,
  skyPose,
  top,
  items,
  phrases,
  extra,
  placeholder,
  busy,
  onSend,
  readOnly,
  instant: immediate = false,
  followLatest = true,
}: ThreadProps) {
  const reduced = useReducedMotion();
  const instant = immediate || (!!skyPose && reduced === true);
  const scroll = useChatScroll(instant, followLatest);
  const avatar = skyPose ? (
    <SkyCloud pose={skyPose} className="tp-avatar" />
  ) : (
    <Cloud className="tp-avatar" />
  );
  return (
    <section className="tp-chat" aria-label={title} data-sky-pose={skyPose}>
      <header className="tp-chat-top">
        <h1>{title}</h1>
        {top}
      </header>
      {messageList(items, scroll, instant, avatar)}
      {!readOnly && composerDock({ skyPose, phrases, extra, placeholder, busy, onSend }, scroll)}
    </section>
  );
}

function phraseButtons(
  row: string[],
  r: number,
  draft: string,
  onPick: (text: string) => void,
  single = false,
) {
  return (single ? [0] : [0, 1, 2, 3]).map((copy) =>
    row.map((text, i) => (
      <button
        key={`${copy}-${text}`}
        type="button"
        className="tp-phrase"
        data-size={(i + r * 2) % 3}
        data-used={draft.includes(text) || undefined}
        aria-hidden={copy > 0 || undefined}
        tabIndex={copy > 0 ? -1 : 0}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onPick(text);
        }}
      >
        {text}
      </button>
    )),
  );
}

/** 输入框上面飘过的开场白，只有文字。 */
function Phrases({
  options,
  draft,
  onPick,
}: {
  options: string[];
  draft: string;
  onPick: (text: string) => void;
}) {
  // 句子多就分两行，朝相反方向飘
  const rows =
    options.length > 4
      ? [options.filter((_, i) => i % 2 === 0), options.filter((_, i) => i % 2 === 1)]
      : [options];
  return (
    <motion.div
      className="tp-stream"
      initial={{ opacity: 0, y: 12, filter: "blur(6px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ delay: 0.4, duration: 0.6 }}
    >
      {rows.map((row, r) => (
        <div
          key={r}
          className="tp-stream-row"
          style={
            { "--speed": `${r ? 46 : 36}s`, "--dir": r ? "reverse" : "normal" } as CSSProperties
          }
        >
          <div className="tp-stream-track">{phraseButtons(row, r, draft, onPick)}</div>
        </div>
      ))}
    </motion.div>
  );
}
