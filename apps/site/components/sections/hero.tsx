"use client";

import { useRef, type PointerEvent } from "react";
import { motion, useMotionValue, useSpring } from "motion/react";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GradientFloor } from "@/components/effects/gradient-floor";
import { GradientText } from "@/components/effects/gradient-text";
import { GridBackground } from "@/components/effects/grid-background";
import { TextReveal } from "@jiaoji/web-kit/components/effects/text-reveal";
import { HeroBeams } from "@/components/effects/hero-beams";
import { KitMarquee } from "@/components/effects/kit-marquee";
import { useMotionPreference } from "@jiaoji/web-kit/components/motion-preference";
import { lanes, StoryCard, StoryPreview } from "./hero-stories";

function useHeroPointer() {
  const { paused } = useMotionPreference();
  const root = useRef<HTMLElement>(null);
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const x = useSpring(pointerX, { stiffness: 45, damping: 25 });
  const y = useSpring(pointerY, { stiffness: 45, damping: 25 });
  const move = (event: PointerEvent<HTMLElement>) => {
    if (paused || event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    pointerX.set((event.clientX / rect.width - 0.5) * 22);
    pointerY.set(((event.clientY - rect.top) / rect.height - 0.5) * 16);
  };
  return { paused, root, pointerX, pointerY, x, y, move };
}

function HeroAtmosphere({ paused }: { paused: boolean }) {
  return (
    <div className="hero-atmosphere" aria-hidden="true">
      <GradientFloor
        className="hero-aurora"
        colors={["var(--primary)", "var(--secondary)", "var(--lime)"]}
        speed={paused ? 0 : 9}
      />
      <div className="hero-glow hero-glow-left" />
      <div className="hero-glow hero-glow-right" />
      <GridBackground
        className="hero-grid-v2"
        size={56}
        speed={paused ? 0 : 16}
        color="color-mix(in srgb, var(--primary) 7%, transparent)"
        fade={90}
        reveal={false}
      />
    </div>
  );
}

function StoryLanes({
  paused,
  x,
  y,
}: Pick<ReturnType<typeof useHeroPointer>, "paused" | "x" | "y">) {
  return (
    <motion.div
      className="hero-messages"
      style={{ x: paused ? 0 : x, y: paused ? 0 : y }}
      aria-hidden="true"
    >
      {lanes.map((lane, i) => (
        <KitMarquee
          key={i}
          speed={lane.speed}
          reverse={i % 2 === 1}
          phase={lane.phase}
          className={"hero-lane hero-lane-" + i}
        >
          {lane.items.map((story) => (
            <StoryCard key={story.title} story={story} compact={lane.compact} />
          ))}
        </KitMarquee>
      ))}
    </motion.div>
  );
}

function TitleUnderline() {
  return (
    <motion.svg
      viewBox="0 0 430 18"
      preserveAspectRatio="none"
      className="hero-underline"
      aria-hidden="true"
    >
      <motion.path
        d="M5 12 Q210 2 425 11"
        fill="none"
        stroke="var(--lime)"
        strokeWidth="9"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1, delay: 0.7 }}
      />
    </motion.svg>
  );
}

function HeroTitle() {
  return (
    <h1 className="hero-title font-heading font-semibold">
      <span className="hero-title-first">
        <TextReveal
          text="办好线下活动，"
          by="char"
          as="span"
          stagger={45}
          duration={850}
          delay={80}
        />
      </span>
      <span className="hero-title-second">
        <GradientText
          colors={["var(--primary)", "var(--night)", "var(--primary)", "var(--primary)"]}
          speed={7}
        >
          认识对的人。
        </GradientText>
        <TitleUnderline />
        <span className="hero-title-spark" aria-hidden="true">
          <Sparkles strokeWidth={1.3} />
        </span>
      </span>
    </h1>
  );
}
function HeroActions() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.65 }}
      className="hero-actions"
    >
      <Button asChild size="xl" className="hero-primary group">
        <a href="/organizer/new">
          办一场活动
          <ArrowRight className="transition-transform group-hover:translate-x-1" />
        </a>
      </Button>
      <Button asChild variant="outline" size="xl" className="hero-secondary group">
        <a href="/go">
          参加活动
          <ArrowRight className="transition-transform group-hover:translate-x-1" />
        </a>
      </Button>
    </motion.div>
  );
}

function HeroInvitation() {
  return (
    <div className="hero-content relative z-10 mx-auto flex max-w-[940px] flex-col items-center px-5 text-center">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65 }}
        className="hero-invitation"
      >
        <span className="hero-live-dot" aria-hidden="true" />
        <span>为 100–300 人的线下活动而设计</span>
        <ArrowRight size={13} />
      </motion.div>
      <HeroTitle />
      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.8, delay: 0.55 }}
        className="hero-description"
      >
        主办方安排报名、日程、签到和组队。
        <br />
        参与者用 AI 做个人主页，认识同场伙伴。
      </motion.p>
      <HeroActions />
      <div className="hero-assurances">
        <span>
          <Check size={14} />
          报名无需先做画像
        </span>
        <span>
          <Sparkles size={14} />
          发布画像后开启 AI 推荐
        </span>
      </div>
    </div>
  );
}

export default function Hero() {
  const { paused, root, pointerX, pointerY, x, y, move } = useHeroPointer();
  return (
    <section
      ref={root}
      id="top"
      className="hero-section relative isolate overflow-hidden"
      onPointerMove={move}
      onPointerLeave={() => {
        pointerX.set(0);
        pointerY.set(0);
      }}
    >
      <HeroAtmosphere paused={paused} />
      <div className="hero-stage">
        <HeroBeams />
        <StoryLanes x={x} y={y} paused={paused} />
        <div className="hero-quiet-zone" aria-hidden="true" />
        <HeroInvitation />
        <StoryPreview />
      </div>
    </section>
  );
}
