import { AnimatePresence, motion, type HTMLMotionProps } from "motion/react";
import { ArrowLeft, ArrowRight, Code2, Heart, Sparkles } from "lucide-react";
import { Avatar, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@jiaoji/web-kit/lib/utils";
import { TiltCard } from "@/components/effects/tilt-card";
import { people, type RecommendedPerson, type RecommendationDemo } from "./demo";

type DeckProps = { demo: RecommendationDemo };
type PersonProps = { person: RecommendedPerson };

function CardBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-44 overflow-hidden rounded-t-[24px] bg-linear-to-b from-secondary to-background"
    >
      <div
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage: "radial-gradient(var(--primary) .6px, transparent .6px)",
          backgroundSize: "14px 14px",
          maskImage: "linear-gradient(to bottom, black, transparent)",
        }}
      />
      <span className="absolute top-8 left-5 flex size-8 rotate-[-12deg] items-center justify-center rounded-xl border border-primary/10 bg-background/80 text-primary/60">
        <Code2 className="size-4" />
      </span>
      <span className="absolute top-11 right-5 flex size-7 rotate-[12deg] items-center justify-center rounded-lg border border-primary/10 bg-lime/70 text-primary">
        <Sparkles className="size-3.5" />
      </span>
    </div>
  );
}

function CardIntroduction({ person }: PersonProps) {
  return (
    <>
      <Avatar className="relative mb-5 size-[104px] shadow-[0_12px_24px_-12px_color-mix(in_srgb,var(--primary)_40%,transparent)] ring-[7px] ring-background after:hidden">
        <AvatarImage src={person.image} alt="" className="object-cover" draggable={false} />
      </Avatar>
      <h3 className="font-heading text-[28px] leading-[34px] font-semibold tracking-[-0.02em]">
        {person.name}
      </h3>
      <p className="mt-1.5 text-[13px] text-muted-foreground">
        {person.role} <span aria-hidden="true">·</span> {person.location}
      </p>
      <p className="mt-5 max-w-[260px] text-sm leading-6 text-body">“{person.intro}”</p>
    </>
  );
}

function PersonCard({ demo }: DeckProps) {
  const { motionPaused, person } = demo;
  return (
    <TiltCard
      className="recommendation-tilt w-full"
      maxTilt={motionPaused ? 0 : 5}
      scale={motionPaused ? 1 : 1.015}
      glare={!motionPaused}
      perspective={1000}
    >
      <div className="relative isolate flex min-h-[390px] flex-col items-center bg-background px-5 pt-8 pb-6 text-center">
        <CardBackground />
        <CardIntroduction person={person} />
        <div className="mt-5 flex flex-wrap justify-center gap-1.5">
          {person.skills.map((skill) => (
            <Badge key={skill} variant="secondary" className="h-auto px-2 py-1 text-[11px]">
              {skill}
            </Badge>
          ))}
        </div>
        <div className="recommendation-looking mt-6 w-full pt-4">
          <p className="mb-1 text-[11px] text-muted-foreground">我在本场公开的需要</p>
          <p className="text-[13px] font-medium text-foreground">{person.looking}</p>
        </div>
      </div>
    </TiltCard>
  );
}

function cardTransitions(motionPaused: boolean) {
  return {
    enter: (travel: number) => ({
      opacity: 0,
      x: motionPaused ? 0 : travel * 55,
      rotate: motionPaused ? 0 : travel * 4,
    }),
    center: { opacity: 1, x: 0, rotate: 0 },
    exit: (travel: number) => ({
      opacity: 0,
      x: motionPaused ? 0 : travel * -55,
      rotate: motionPaused ? 0 : travel * -4,
    }),
  };
}

function cardControls({
  selectPerson,
  index,
}: RecommendationDemo): Pick<HTMLMotionProps<"div">, "onDragEnd" | "onKeyDown"> {
  return {
    onDragEnd: (_, info) => {
      if (Math.abs(info.offset.x) > 55)
        selectPerson(index + (info.offset.x < 0 ? 1 : -1), info.offset.x < 0 ? 1 : -1);
    },
    onKeyDown: (event) => {
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        selectPerson(
          index + (event.key === "ArrowRight" ? 1 : -1),
          event.key === "ArrowRight" ? 1 : -1,
        );
      }
    },
  };
}

function SlidingCard({ demo }: DeckProps) {
  const { person, direction, motionPaused } = demo;
  const { onKeyDown, onDragEnd } = cardControls(demo);
  // 切换人物时只更换卡片内容，方向键的焦点一直留在同一个容器上。
  return (
    <div
      role="group"
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label={`${person.name}的人物卡片，可用左右方向键切换`}
      className="relative touch-pan-y rounded-[24px] outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <AnimatePresence initial={false} mode="wait" custom={direction}>
        <motion.div
          key={person.name}
          custom={direction}
          variants={cardTransitions(motionPaused)}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: motionPaused ? 0 : 0.25 }}
          drag={motionPaused ? false : "x"}
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.6}
          dragSnapToOrigin
          onDragEnd={onDragEnd}
        >
          <PersonCard demo={demo} />
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function DeckActions({ demo }: DeckProps) {
  const { liked, toggleInterest, index, selectPerson } = demo;
  return (
    <div className="mx-auto mt-6 flex max-w-[330px] items-center justify-between gap-2">
      <Button
        variant="outline"
        size="icon-lg"
        aria-label="上一位队友"
        onClick={() => selectPerson(index - 1, -1)}
        className="size-11 rounded-full border-0 bg-background/80 shadow-none hover:bg-background"
      >
        <ArrowLeft />
      </Button>
      <Button
        variant={liked ? "secondary" : "default"}
        onClick={toggleInterest}
        aria-pressed={liked}
        className="h-11 min-w-0 flex-1 gap-1.5 rounded-xl px-2.5 text-[13px] sm:flex-none sm:gap-2 sm:px-5 sm:text-sm"
      >
        <Heart className={cn(liked && "fill-current")} aria-hidden="true" />
        {liked ? "已标记兴趣" : "感兴趣"}
      </Button>
      <Button
        variant="outline"
        size="icon-lg"
        aria-label="下一位队友"
        onClick={() => selectPerson(index + 1)}
        className="size-11 rounded-full border-0 bg-background/80 shadow-none hover:bg-background"
      >
        <ArrowRight />
      </Button>
    </div>
  );
}

function DeckIndicators({ demo }: DeckProps) {
  const { index, selectPerson } = demo;
  return (
    <div className="mt-3 flex items-center justify-center gap-1" aria-label="选择推荐人选">
      {people.map((candidate, candidateIndex) => (
        <button
          key={candidate.name}
          type="button"
          aria-label={`查看${candidate.name}`}
          aria-pressed={index === candidateIndex}
          onClick={() => selectPerson(candidateIndex, candidateIndex >= index ? 1 : -1)}
          className="flex size-8 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span
            className={cn(
              "h-1.5 rounded-full transition-all",
              index === candidateIndex ? "w-5 bg-primary" : "w-1.5 bg-primary/20",
            )}
          />
        </button>
      ))}
    </div>
  );
}

export function RecommendationDeck({ demo }: DeckProps) {
  const { liked } = demo;
  return (
    <div className="recommendation-deck min-w-0 px-3 pt-4 pb-2">
      <div className="relative mx-auto max-w-[330px] pt-3">
        <div
          aria-hidden="true"
          className="absolute inset-x-3 top-2 bottom-2 rotate-[-4deg] rounded-[24px] bg-primary/8"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-1 top-3 bottom-1 rotate-[3deg] rounded-[24px] bg-background/65 shadow-sm"
        />
        <SlidingCard demo={demo} />
      </div>
      <DeckActions demo={demo} />
      <DeckIndicators demo={demo} />
      <p
        className="min-h-9 text-center text-[11px] leading-[18px] text-muted-foreground"
        role="status"
        aria-live="polite"
      >
        {liked ? "演示已标记，未发送好友申请。" : "用左右方向键或两侧按钮切换伙伴。"}
      </p>
    </div>
  );
}
