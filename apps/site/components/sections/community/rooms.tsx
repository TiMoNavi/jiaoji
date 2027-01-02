import { Code2, Hash, MessageCircle, Pause, Play, RotateCcw, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@jiaoji/web-kit/lib/utils";
import { rooms, type DemoProps } from "./demo";
import { CommunityThread } from "./thread";

function ChatToolbar({ demo }: DemoProps) {
  const { paused, setPaused, globalPaused, replayRoom } = demo;
  return (
    <div className="community-chat-toolbar flex h-12 shrink-0 items-center justify-between gap-2 px-4">
      <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="community-live-dot size-1.5 shrink-0 rounded-full bg-primary" />
        想法群聊<span className="text-muted-foreground/40">/</span>互动演示
      </span>
      <div className="flex shrink-0 items-center gap-0.5 rounded-xl bg-background/70 px-0.5">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={globalPaused ? "页面动画已暂停" : paused ? "播放聊天演示" : "暂停聊天演示"}
          onClick={() => setPaused((value) => !value)}
          disabled={globalPaused}
        >
          {paused || globalPaused ? <Play /> : <Pause />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={globalPaused ? "重置当前聊天演示" : "重播当前聊天演示"}
          onClick={replayRoom}
        >
          <RotateCcw />
        </Button>
      </div>
    </div>
  );
}

function RoomRail() {
  return (
    <div
      aria-hidden
      className="hidden w-12 shrink-0 flex-col items-center gap-6 bg-secondary/50 py-6 xl:flex"
    >
      <span className="community-rail-active flex size-8 items-center justify-center rounded-xl bg-primary text-white">
        <MessageCircle className="size-4" />
      </span>
      <Users className="size-4 text-muted-foreground/50" />
      <Code2 className="size-4 text-muted-foreground/50" />
    </div>
  );
}

function RoomLink({ item, demo }: DemoProps & { item: (typeof rooms)[number] }) {
  const { roomId, selectRoom } = demo;
  return (
    <button
      data-room-id={item.id}
      type="button"
      onClick={() => selectRoom(item.id)}
      aria-current={roomId === item.id ? "true" : undefined}
      className={cn(
        "flex w-full items-start gap-2.5 rounded-xl p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary",
        roomId === item.id ? "community-room-active bg-background" : "hover:bg-background/70",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg",
          roomId === item.id
            ? "bg-primary text-white shadow-sm"
            : "bg-background text-muted-foreground",
        )}
      >
        <Hash className="size-3.5" />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold">{item.title}</span>
        <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">
          {item.topic}
        </span>
      </span>
    </button>
  );
}

function RoomList({ demo }: DemoProps) {
  const { showList } = demo;
  return (
    <aside
      aria-label="演示想法群列表"
      className={cn(
        "min-h-0 shrink-0 flex-col bg-muted md:flex md:w-[170px]",
        showList ? "absolute inset-0 z-20 flex w-full md:static md:inset-auto md:z-auto" : "hidden",
      )}
    >
      <div className="px-4 pb-4 pt-5">
        <p className="font-semibold">我们的想法</p>
        <p className="mt-1.5 text-[11px] text-muted-foreground">周末造物场 · 演示</p>
      </div>
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2">
        {rooms.map((item) => (
          <RoomLink key={item.id} item={item} demo={demo} />
        ))}
      </nav>
      <div className="m-3 rounded-xl bg-secondary/50 p-3 text-[11px] leading-relaxed text-muted-foreground">
        这里是讨论示例。参加活动后，可以在广场交流。
      </div>
    </aside>
  );
}

export function CommunityChat({ demo }: DemoProps) {
  return (
    <Card className="community-chat-shell min-w-0 gap-0 overflow-hidden rounded-[24px] border-0 bg-background p-0 text-foreground ring-0 lg:w-[64%]">
      <ChatToolbar demo={demo} />
      <div className="relative flex h-[470px] min-h-0 md:h-[480px]">
        <RoomRail />
        <RoomList demo={demo} />
        <CommunityThread demo={demo} />
      </div>
    </Card>
  );
}
