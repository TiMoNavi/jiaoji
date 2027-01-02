"use client";

import { useState, type CSSProperties } from "react";
import { ArrowRight, ArrowUpRight, Plus, Sparkles } from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { KineticHeading } from "@/components/effects/kinetic-heading";
import { TiltCard } from "@/components/effects/tilt-card";
import { BlurCrossfade } from "@/components/effects/blur-crossfade";
import { useMotionPreference } from "@jiaoji/web-kit/components/motion-preference";
import { people } from "@jiaoji/web-kit/lib/people";
import { RoleLabel } from "./role-label";

// Kit cta6: centered invitation above an alternating-width, offset portrait row.
// Local composition: AffectUI TiltCard / BlurCrossfade with Signalry tokens.
const invitations = [
  "我来写界面，一起把想法变成能用的东西。",
  "我来接 AI，你来决定它能帮谁。",
  "我来想体验，一起把每个细节做好。",
  "先做一个小版本？我今晚就能开工。",
  "想试一点好玩的交互，刚好缺个搭档。",
  "后端交给我，我们把这个点子跑起来。",
];

function InvitationHeading() {
  return (
    <header className="invitation-heading mx-auto flex max-w-3xl flex-col items-center text-center">
      <span className="invitation-kicker">
        <Sparkles size={14} aria-hidden /> 下一场活动，等你来
      </span>
      <KineticHeading first="下一场，" second="一起去现场。" />
      <p className="mt-6 max-w-[540px] text-base leading-8 text-muted-foreground">
        主办方可以先建活动，再分享报名链接。
        <br className="hidden sm:block" />
        有邀请码？登录后到「我的活动」里填写。
      </p>
      <div className="invitation-actions mt-6 flex flex-wrap justify-center gap-3">
        <Button asChild size="xl" className="hero-primary">
          <a href="/organizer/new">
            办一场活动
            <ArrowRight />
          </a>
        </Button>
        <Button asChild size="xl" variant="secondary">
          <a href="/go">
            参加活动
            <ArrowUpRight />
          </a>
        </Button>
      </div>
    </header>
  );
}

const roleTones = [
  "bg-secondary text-primary",
  "bg-lime text-night",
  "bg-primary text-primary-foreground",
];

type PortraitProps = {
  person: (typeof people)[number];
  index: number;
  selected: number;
  setSelected: (index: number) => void;
  paused: boolean;
};
function PortraitButton({ person, index, selected, setSelected }: PortraitProps) {
  return (
    <button
      type="button"
      className="invitation-person"
      aria-label={"看看" + person.name + "的邀请，" + person.role}
      aria-pressed={selected === index}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setSelected(index);
      }}
      onFocus={() => setSelected(index)}
      onClick={() => setSelected(index)}
    >
      <span
        className={
          "invitation-portrait-image grid place-items-center text-[12px] font-medium md:text-sm " +
          roleTones[index % roleTones.length]
        }
      >
        <RoleLabel role={person.role} />
      </span>
      <span className="invitation-person-caption">
        <strong>{person.name}</strong>
        <span>{person.english}</span>
      </span>
      <span className="invitation-person-dot" aria-hidden="true" />
    </button>
  );
}

function InvitationPortrait(props: PortraitProps) {
  const { index, paused } = props;
  return (
    <div
      className="invitation-portrait-slot"
      style={
        {
          "--portrait-delay": `${index * -0.85}s`,
          "--portrait-angle": `${[-7, 4, -3, 5, -5, 7][index]}deg`,
        } as CSSProperties
      }
    >
      <div className="invitation-portrait-float">
        <TiltCard
          className="invitation-tilt"
          maxTilt={paused ? 0 : 8}
          scale={paused ? 1 : 1.025}
          glare={!paused}
        >
          <PortraitButton {...props} />
        </TiltCard>
      </div>
      {index === 2 && (
        <a href="#profile" className="invitation-your-place">
          <Plus size={22} aria-hidden />
          <strong>你的位置</strong>
          <span>等你来介绍</span>
        </a>
      )}
    </div>
  );
}

function InvitationBottom() {
  return (
    <div className="invitation-bottom">
      <Brand />
      <p>从相遇，到一起做出来。</p>
      <a href="#top">
        再看一遍
        <ArrowUpRight size={15} />
      </a>
    </div>
  );
}

export default function Footer() {
  const [selected, setSelected] = useState(0);
  const { paused } = useMotionPreference();
  return (
    <footer
      id="invitation"
      className="invitation-section page-section"
      data-paused={paused || undefined}
    >
      <div className="invitation-wash" aria-hidden="true" />
      <div className="section-container relative">
        <InvitationHeading />
        <div className="invitation-quote" aria-live="polite" aria-atomic="true">
          <BlurCrossfade id={selected} duration={paused ? 0 : 420} blur={6} morph="none">
            <p>
              <span>{people[selected].name}</span>「{invitations[selected]}」
            </p>
          </BlurCrossfade>
        </div>
        <div className="invitation-portraits" aria-label="看看示例伙伴的邀请" data-no-page-turn>
          {people.map((person, index) => (
            <InvitationPortrait
              key={person.name}
              index={index}
              person={person}
              paused={paused}
              selected={selected}
              setSelected={setSelected}
            />
          ))}
        </div>
        <p className="invitation-hint">选择一位伙伴，看看对方的邀请</p>
        <InvitationBottom />
        <p className="invitation-demo">本页人物、资料、推荐和互动均为演示</p>
      </div>
    </footer>
  );
}
