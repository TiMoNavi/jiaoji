import Image from "next/image";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, Check, Code2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MaterialSurface } from "@/components/effects/material-surface";
import type { DemoProps } from "./demo";

function EventArt() {
  return (
    <div
      aria-hidden
      className="community-event-art absolute -right-5 top-10 flex size-[140px] rotate-[-12deg] items-center justify-center rounded-[30px] bg-background text-primary shadow-xl"
    >
      <div className="absolute left-6 top-5 flex gap-1.5">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-1.5 rounded-full bg-primary/20" />
        ))}
      </div>
      <Code2 className="mt-3 size-[76px] stroke-[1.25]" />
    </div>
  );
}

function JoiningSparks() {
  return (
    <div aria-hidden className="community-join-sparks pointer-events-none absolute inset-0 z-20">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className="community-spark absolute size-1.5 rounded-full bg-primary"
          style={{
            left: `${20 + i * 13}%`,
            top: `${25 + (i % 3) * 15}%`,
            animationDelay: `${i * 0.07}s`,
          }}
        />
      ))}
    </div>
  );
}

function EventPoster({ joined }: { joined: boolean }) {
  return (
    <div className="community-event-poster relative mt-6 flex min-h-[180px] items-center overflow-hidden rounded-2xl bg-lime p-6 text-night">
      <div aria-hidden className="community-poster-light pointer-events-none absolute inset-0" />
      <div className="relative z-10">
        <span className="font-heading text-[11px] font-bold tracking-[0.12em]">BUILD TOGETHER</span>
        <h3 className="mt-3 font-heading text-[36px] font-semibold leading-[1.2] tracking-[-0.03em]">
          周末
          <br />
          造物场
        </h3>
      </div>
      <EventArt />
      <div
        aria-hidden
        className="absolute -bottom-14 right-7 size-28 rounded-full bg-primary/10 blur-[2px]"
      />
      {joined && <JoiningSparks />}
    </div>
  );
}

function EventMembers({ demo }: DemoProps) {
  const { joined, motionPaused } = demo;
  return (
    <div className="mb-6 mt-5 flex items-center gap-3">
      <div className="flex shrink-0 -space-x-2">
        {[2, 1, 3, 4].map((avatar, index) => (
          <Image
            key={avatar}
            src="/avatars/default-circle.png"
            alt=""
            width={32}
            height={32}
            style={{ animationDelay: `${index * -0.8}s` }}
            className="community-member-avatar size-8 rounded-full border-2 border-background object-cover"
          />
        ))}
        <AnimatePresence>
          {joined && (
            <motion.span
              aria-hidden
              initial={{ scale: motionPaused ? 1 : 0, opacity: motionPaused ? 1 : 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: motionPaused ? 1 : 0, opacity: 0 }}
              transition={{ duration: motionPaused ? 0 : 0.3 }}
              className="relative z-10 flex size-8 items-center justify-center rounded-full border-2 border-background bg-lime text-[11px] font-semibold text-night"
            >
              我
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <span className="text-[11px] text-muted-foreground">不同技能，同一个出发点</span>
    </div>
  );
}

function JoinEvent({ demo }: DemoProps) {
  const { joined, setJoined, setNotice } = demo;
  return (
    <Button
      variant="lime"
      size="xl"
      className="community-join-button relative mt-auto w-full overflow-hidden text-sm"
      onClick={() => {
        setJoined((value) => !value);
        setNotice(joined ? "已退出本地活动演示。" : "已体验加入演示活动，没有创建真实成员关系。");
      }}
    >
      {joined ? (
        <>
          <Check className="size-4" />
          已体验加入 · 点击重置
        </>
      ) : (
        <>
          体验加入活动
          <ArrowRight className="size-4" />
        </>
      )}
    </Button>
  );
}

export function EventPanel({ demo }: DemoProps) {
  const { joined } = demo;
  return (
    <MaterialSurface
      id="demo-event"
      data-joined={joined ? "true" : "false"}
      className="community-event-panel relative flex min-w-0 flex-col rounded-[24px] p-7 md:p-8 lg:w-[36%]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">下一段合作，从这里开始</span>
        <Badge
          variant="outline"
          className="h-auto shrink-0 rounded-full border-0 bg-background/85 px-2.5 py-1.5 text-[11px] text-muted-foreground"
        >
          演示活动
        </Badge>
      </div>
      <EventPoster joined={joined} />
      <div className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
        <MapPin className="size-3.5 text-primary" />
        线下相见，线上一起推进
      </div>
      <p className="mt-3 text-sm leading-[1.8] text-body">
        带上你的技能，也带上还没完成的想法。通过邀请码加入活动，遇见这次和你同场的伙伴。
      </p>
      <EventMembers demo={demo} />
      <JoinEvent demo={demo} />
      <p className="mt-3 text-center text-[11px] text-muted-foreground">
        实际报名、审批或名单核验以本场要求为准
      </p>
    </MaterialSurface>
  );
}
