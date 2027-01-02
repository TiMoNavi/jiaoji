"use client";

import { useState } from "react";
import { ArrowDown, ArrowRight, Pause, Play, Sparkles } from "lucide-react";
import {
  AiCompanion,
  GradientFloor,
  GridBackground,
  HeroBeams,
  KineticHeading,
  KitMarquee,
  MotionPreferenceProvider,
  aiCompanionLabels,
  useMotionPreference,
  type AiCompanionState,
} from "@jiaoji/motion";
import { Button, IllustratedAvatar, illustratedPortraits } from "@jiaoji/ui";
import { controlExamples, motionExamples, stories, Story } from "./examples";

function MotionToggle() {
  const { paused, reduced, toggle } = useMotionPreference();
  return (
    <Button
      size="icon"
      variant="ghost"
      type="button"
      aria-label="减少动态效果"
      aria-pressed={paused}
      title={reduced ? "系统已启用减少动态效果" : "减少动态效果"}
      disabled={reduced}
      onClick={toggle}
    >
      {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
    </Button>
  );
}

function previewNavigation() {
  return (
    <header className="showcase-nav">
      <a href="#preview" className="showcase-brand">
        <span className="showcase-brand-mark">
          <Sparkles size={19} aria-hidden />
        </span>
        <span>交集</span>
        <span className="showcase-nav-label">设计系统</span>
      </a>
      <nav className="showcase-nav-links" aria-label="设计系统导航">
        <a href="#components">组件</a>
        <a href="#motion">动效</a>
        <a href="#companion">助手</a>
      </nav>
      <MotionToggle />
    </header>
  );
}

function previewBackground() {
  return (
    <div className="showcase-atmosphere" aria-hidden>
      <GradientFloor className="showcase-floor" speed={14} />
      <GridBackground className="showcase-grid" />
      <HeroBeams />
      <div className="showcase-lanes">
        <KitMarquee phase={0.18}>
          {stories.map((story, index) => (
            <Story key={story} index={index} />
          ))}
        </KitMarquee>
        <KitMarquee reverse speed={31} phase={0.51}>
          {stories.map((story, index) => (
            <Story key={story} index={index} featured={index === 1} />
          ))}
        </KitMarquee>
        <KitMarquee phase={0.38}>
          {stories.map((story, index) => (
            <Story key={story} index={index} />
          ))}
        </KitMarquee>
      </div>
    </div>
  );
}

function previewStage() {
  return (
    <section className="showcase-stage" aria-labelledby="preview-title">
      {previewBackground()}
      <div className="showcase-stage-content">
        <KineticHeading
          as="h1"
          id="preview-title"
          first="交集设计系统"
          second="组件与动效"
          replay={false}
        />
        <div className="showcase-actions">
          <Button asChild size="xl">
            <a href="#components">
              查看组件
              <ArrowRight aria-hidden />
            </a>
          </Button>
          <Button asChild size="xl" variant="inverse">
            <a href="#motion">
              查看动效
              <ArrowDown aria-hidden />
            </a>
          </Button>
        </div>
        <div className="showcase-samples" aria-hidden>
          {illustratedPortraits.map((item, index) => (
            <IllustratedAvatar key={item.background} portrait={index} className="size-9" />
          ))}
        </div>
      </div>
    </section>
  );
}

function companionExample(
  companion: AiCompanionState,
  setCompanion: (value: AiCompanionState) => void,
) {
  return (
    <section id="companion" className="showcase-section" aria-labelledby="companion-title">
      <h2 id="companion-title">助手形象</h2>
      <div className="showcase-cloud">
        <AiCompanion state={companion} showStatus />
        <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="助手状态">
          {Object.entries(aiCompanionLabels).map(([state, label]) => (
            <Button
              key={state}
              type="button"
              aria-pressed={companion === state}
              variant={companion === state ? "default" : "secondary"}
              onClick={() => setCompanion(state as AiCompanionState)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
    </section>
  );
}

function ShowcaseContent() {
  const [source, setSource] = useState("github");
  const [companion, setCompanion] = useState<AiCompanionState>("idle");

  return (
    <>
      <a href="#preview" className="showcase-skip">
        跳到设计预览
      </a>
      {previewNavigation()}
      <main id="preview">
        {previewStage()}
        {controlExamples(setCompanion)}
        {motionExamples(source, setSource)}
        {companionExample(companion, setCompanion)}
      </main>
    </>
  );
}

export function Showcase() {
  return (
    <MotionPreferenceProvider>
      <ShowcaseContent />
    </MotionPreferenceProvider>
  );
}
