"use client";

// Adapted from Signalry's Features spacing and HeroDashboard three-column shell.
import { Sparkles, Pause, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { KineticHeading } from "@/components/effects/kinetic-heading";
import { useRecommendationDemo, type RecommendationDemo } from "./recommendation/demo";
import { RecommendationDeck } from "./recommendation/deck";
import { RecommendationStory, RecommendationReasons } from "./recommendation/notes";

function RecommendationIntro() {
  return (
    <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
      <div>
        <Badge variant="secondary" className="mb-5 h-auto gap-1.5 px-3 py-1.5">
          <Sparkles aria-hidden="true" />
          本场 AI 推荐
        </Badge>
        <KineticHeading id="recommendations-heading" first="有些合拍，" second="值得展开聊聊。" />
      </div>
      <p className="max-w-[410px] text-base leading-[1.75] text-muted-foreground md:text-lg">
        发布画像后，AI
        会结合此刻的活动和你的需要，推荐同场伙伴，说明你们能怎样互补。是否发出介绍请求，由你决定。
      </p>
    </div>
  );
}

function RecommendationToolbar({ demo }: { demo: RecommendationDemo }) {
  const { motionPaused, autoplay, setAutoplay } = demo;
  return (
    <div className="recommendation-toolbar mb-6 flex flex-wrap items-center justify-between gap-3 py-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="flex items-center gap-2 font-semibold text-foreground">
          <span className="size-2 rounded-full bg-primary" />
          周末造物场
        </span>
        <span className="text-muted-foreground">当前活动内推荐 · 演示数据</span>
      </div>
      <Button
        size="sm"
        variant="ghost"
        disabled={motionPaused}
        className="h-9 shrink-0 gap-1.5 text-xs text-muted-foreground"
        aria-label={
          motionPaused
            ? "全站动效已暂停，可手动浏览推荐人选"
            : autoplay
              ? "暂停自动切换推荐人选"
              : "自动切换推荐人选"
        }
        onClick={() => setAutoplay((current) => !current)}
      >
        {autoplay && !motionPaused ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        {motionPaused ? "手动浏览" : autoplay ? "暂停轮播" : "自动浏览"}
      </Button>
    </div>
  );
}

function RecommendationStage({ demo }: { demo: RecommendationDemo }) {
  const { setHovered, setFocused, person, motionPaused } = demo;
  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
      className="recommendation-stage min-w-0 text-base"
    >
      <RecommendationToolbar demo={demo} />
      <div className="grid min-w-0 grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1.15fr)_minmax(0,.9fr)] lg:gap-7 xl:gap-10">
        <RecommendationDeck demo={demo} />
        <RecommendationStory person={person} motionPaused={motionPaused} />
        <RecommendationReasons person={person} motionPaused={motionPaused} />
      </div>
    </div>
  );
}

export default function Recommendations() {
  const demo = useRecommendationDemo();
  const { sectionRef, motionPaused } = demo;
  return (
    <section
      ref={sectionRef}
      id="recommendations"
      aria-labelledby="recommendations-heading"
      data-paused={motionPaused || undefined}
      className="recommendations-section flex w-full scroll-mt-24 justify-center bg-background px-5 py-16 md:px-10 md:py-20 lg:px-24 lg:py-[120px]"
    >
      <div className="flex w-full max-w-[1248px] flex-col gap-12 md:gap-16">
        <RecommendationIntro />
        <RecommendationStage demo={demo} />
      </div>
      <style>
        {
          ".recommendations-section .recommendation-tilt { display: block; --ui-tc-radius: 24px; --ui-tc-shadow: 0 6px 14px -10px color-mix(in srgb,var(--night) 18%,transparent), 0 20px 36px -25px color-mix(in srgb,var(--primary) 38%,transparent); --ui-tc-shadow-active: 0 12px 20px -15px color-mix(in srgb,var(--night) 22%,transparent), 0 28px 44px -22px color-mix(in srgb,var(--primary) 40%,transparent); } .recommendations-section[data-paused] .ui-tc-card { transform: none; transition: none; } .recommendations-section[data-paused] .ui-gt__fill { animation-play-state: paused; } .recommendations-section[data-paused] .ui-gt__fill, .recommendations-section[data-paused] .ui-gt__base { transition: none; } .recommendations-section[data-paused] .ui-bx__layer--out { display: none; } .recommendations-section[data-paused] .ui-bx__layer--in { animation: none; }"
        }
      </style>
    </section>
  );
}
