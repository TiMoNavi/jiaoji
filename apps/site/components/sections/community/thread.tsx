import Image from "next/image";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, Sparkles, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@jiaoji/web-kit/lib/utils";
import type { DemoMessage, DemoProps } from "./demo";

function MessageAvatar({ message }: { message: DemoMessage }) {
  if (message.ai)
    return (
      <span className="community-ai-avatar flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
        <Sparkles className="size-4" aria-hidden />
      </span>
    );
  if (message.own)
    return (
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-primary shadow-sm">
        我
      </span>
    );
  return (
    <Image
      src={`/avatars/avatar-${message.avatar}.jpg`}
      alt=""
      width={32}
      height={32}
      className="size-8 shrink-0 rounded-full object-cover shadow-sm"
    />
  );
}
function MessageBody({ message }: { message: DemoMessage }) {
  return (
    <div className="min-w-0 max-w-[88%]">
      <div
        title={message.role}
        className={cn("mb-1.5 text-[11px] text-muted-foreground", message.own && "text-right")}
      >
        {message.name}
      </div>
      <div
        className={cn(
          "community-bubble rounded-2xl px-3.5 py-3 text-[13px] leading-[1.8] break-words",
          message.ai
            ? "community-ai-bubble rounded-tl-sm text-body"
            : message.own
              ? "community-own-bubble rounded-tr-sm bg-primary text-white"
              : "rounded-tl-sm bg-background text-body",
        )}
      >
        {message.text}
      </div>
    </div>
  );
}

function ThreadHeader({ demo }: DemoProps) {
  const { room, openList, chatHeading } = demo;
  return (
    <div className="community-thread-header relative z-10 flex h-[70px] shrink-0 items-center gap-2 bg-background/85 px-3 backdrop-blur-sm md:px-5">
      <Button
        variant="ghost"
        size="icon-sm"
        className="md:hidden"
        onClick={openList}
        aria-label="返回演示会话列表"
      >
        <ArrowLeft />
      </Button>
      <div className="min-w-0">
        <h3
          ref={chatHeading}
          tabIndex={-1}
          className="rounded text-sm font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary"
        >
          {room.title}
        </h3>
        <p className="mt-1 text-[11px] text-muted-foreground">{room.members}</p>
      </div>
      <span className="ml-auto hidden shrink-0 items-center gap-1.5 rounded-full bg-secondary/70 px-2.5 py-1.5 text-[11px] font-medium text-primary sm:flex">
        <Sparkles className="size-3" />
        AI 在群里
      </span>
    </div>
  );
}

function ThreadMessages({ demo }: DemoProps) {
  const { roomId, messages, motionPaused } = demo;
  return (
    <AnimatePresence initial={false}>
      {messages.map((message) => (
        <motion.div
          key={`${roomId}-${message.id}`}
          initial={{ opacity: motionPaused ? 1 : 0, y: motionPaused ? 0 : 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: motionPaused ? 0 : 0.35 }}
          className={cn("mb-4 flex items-start gap-2.5", message.own && "flex-row-reverse")}
        >
          <MessageAvatar message={message} />
          <MessageBody message={message} />
        </motion.div>
      ))}
    </AnimatePresence>
  );
}

function TypingIndicator({ nextMessage }: { nextMessage: DemoMessage | undefined }) {
  return (
    <div
      className="community-typing flex w-fit items-center gap-1.5 rounded-full bg-background px-2 py-1.5 text-[11px] text-muted-foreground shadow-sm"
      aria-label="演示伙伴正在输入"
    >
      {nextMessage?.avatar ? (
        <Image
          src={`/avatars/avatar-${nextMessage.avatar}.jpg`}
          alt=""
          width={20}
          height={20}
          className="mr-1 size-5 rounded-full object-cover"
        />
      ) : (
        <Sparkles className="mr-1 size-3.5 text-primary" />
      )}
      <span className="mr-1">伙伴正在输入</span>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="community-dot size-1 rounded-full bg-primary/50"
          style={{ animationDelay: `${i * 0.18}s` }}
        />
      ))}
    </div>
  );
}

function MessageLog({ demo }: DemoProps) {
  const { viewport, followBottom, room, playing, nextMessage } = demo;
  return (
    <div
      ref={viewport}
      onScroll={(event) => {
        const target = event.currentTarget;
        followBottom.current = target.scrollHeight - target.scrollTop - target.clientHeight < 80;
      }}
      role="log"
      aria-label={`${room.title}演示消息`}
      aria-live="off"
      tabIndex={0}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 outline-offset-[-3px] focus-visible:outline-2 focus-visible:outline-primary md:px-5"
    >
      <p className="mb-5 text-center text-[11px] text-muted-foreground/75">
        一个想法，正在变成一支小队
      </p>
      <ThreadMessages demo={demo} />
      {playing && <TypingIndicator nextMessage={nextMessage} />}
    </div>
  );
}
function MessageForm({ demo }: DemoProps) {
  const { roomId, send, drafts, setDrafts } = demo;
  return (
    <form onSubmit={send} className="flex min-w-0 items-center gap-2">
      <label htmlFor="demo-chat-message" className="sr-only">
        输入演示消息
      </label>
      <Input
        id="demo-chat-message"
        value={drafts[roomId]}
        maxLength={300}
        onChange={(event) => setDrafts((current) => ({ ...current, [roomId]: event.target.value }))}
        placeholder="说说你的想法…"
        autoComplete="off"
        className="h-10 rounded-xl border-transparent bg-muted text-xs shadow-none focus-visible:bg-background"
      />
      <Button
        type="submit"
        size="icon-lg"
        disabled={!drafts[roomId].trim()}
        aria-label="发送演示消息"
        className="community-send-button rounded-xl"
      >
        <Send className="size-4" />
      </Button>
    </form>
  );
}

function MessageComposer({ demo }: DemoProps) {
  const { askAI } = demo;
  return (
    <div className="community-composer relative z-10 shrink-0 bg-background px-3 pb-3 pt-2.5 md:px-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="xs"
          onClick={askAI}
          className="h-7 gap-1.5 rounded-lg bg-secondary/50 px-2 text-[11px] text-primary hover:bg-secondary"
        >
          <Sparkles className="size-3" />让 AI 理清下一步
        </Button>
        <span className="text-[11px] text-muted-foreground">仅本地演示</span>
      </div>
      <MessageForm demo={demo} />
    </div>
  );
}

export function CommunityThread({ demo }: DemoProps) {
  const { showList } = demo;
  return (
    <div
      className={cn("min-w-0 flex-1 flex-col bg-muted/35", showList ? "hidden md:flex" : "flex")}
    >
      <ThreadHeader demo={demo} />
      <MessageLog demo={demo} />
      <MessageComposer demo={demo} />
    </div>
  );
}
