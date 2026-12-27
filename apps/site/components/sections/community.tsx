"use client";
import { ChevronRight, MessageCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { KineticHeading } from "@/components/effects/kinetic-heading";
import { useCommunityDemo } from "./community/demo";
import { CommunityChat } from "./community/rooms";
import { EventPanel } from "./community/event-panel";

function CommunityLights() {
  return (
    <>
      <div
        aria-hidden
        className="community-aurora community-aurora-violet pointer-events-none absolute -right-36 top-16 size-[620px] rounded-full"
      />
      <div
        aria-hidden
        className="community-aurora community-aurora-lime pointer-events-none absolute -bottom-64 -left-48 size-[560px] rounded-full"
      />
      <div
        aria-hidden
        className="community-horizon pointer-events-none absolute inset-x-0 top-[47%] h-px"
      />
    </>
  );
}

function CommunityIntroduction() {
  return (
    <div className="mb-12 flex flex-col justify-between gap-6 lg:mb-16 lg:flex-row lg:items-end">
      <div>
        <Badge
          variant="outline"
          className="mb-5 h-auto gap-2 rounded-full border-0 bg-secondary px-3.5 py-2 text-body backdrop-blur-sm"
        >
          <MessageCircle className="size-3.5 text-primary" />
          一起，把想法做出来
        </Badge>
        <KineticHeading first="从「你好」，" second="到「我们来做」。" />
      </div>
      <p className="max-w-[400px] text-base leading-[1.8] text-muted-foreground md:text-lg">
        到场后看日程、签到、组队、交作品。
        <br />
        现场还可以在广场交流，参加比赛、打卡或抽奖。具体环节由主办方开启。
      </p>
    </div>
  );
}

function CommunityNotice({ notice }: { notice: string }) {
  return (
    <>
      <div className="mt-5 min-h-5 text-center text-xs text-muted-foreground" role="status">
        {notice || "这里的伙伴、消息与活动均为演示。试着发一句话，或请 AI 整理一下。"}
      </div>
      <div className="mt-12 flex flex-col items-center justify-between gap-4 pt-7 text-sm text-muted-foreground sm:flex-row">
        <span>双方同意后，才能交换各自授权的联系方式。</span>
        <a
          href="#recommendations"
          className="flex min-h-11 items-center gap-2 rounded-lg text-primary transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          先遇见你的下一位队友
          <ChevronRight className="size-4" />
        </a>
      </div>
    </>
  );
}

export default function Community() {
  const demo = useCommunityDemo();
  const { motionPaused, inView, stage, notice } = demo;
  return (
    <section
      id="community"
      data-paused={motionPaused || !inView ? "true" : "false"}
      className="community-scene relative overflow-hidden bg-muted px-5 py-16 text-foreground md:px-10 md:py-20 lg:px-24 lg:py-[120px]"
    >
      <CommunityLights />
      <div className="relative mx-auto w-full max-w-[1248px]">
        <CommunityIntroduction />
        <div
          ref={stage}
          data-paused={motionPaused ? "true" : "false"}
          className="community-stage flex flex-col gap-5 lg:flex-row"
        >
          <CommunityChat demo={demo} />
          <EventPanel demo={demo} />
        </div>
        <CommunityNotice notice={notice} />
      </div>
      <style>{communityStyles}</style>
    </section>
  );
}
const communityStyles = `
        /* AffectUI GradientText and Signalry motion adapted to this section only. */
        .community-scene { isolation: isolate; }
        .community-aurora { filter: blur(90px); animation: community-aurora-drift 16s ease-in-out infinite alternate; opacity: .8; }
        .community-aurora-violet { background: radial-gradient(circle, color-mix(in srgb, var(--primary) 18%, transparent), transparent 70%); }
        .community-aurora-lime { background: radial-gradient(circle, color-mix(in srgb, var(--lime) 22%, transparent), transparent 68%); animation-delay: -8s; }
        .community-horizon { background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--primary) 35%, transparent), transparent); box-shadow: 0 0 65px 25px color-mix(in srgb, var(--primary) 7%, transparent); }
        .community-chat-shell { box-shadow: 0 28px 80px -28px color-mix(in srgb, var(--primary) 30%, transparent), 0 8px 32px color-mix(in srgb, var(--primary) 7%, transparent); }
        .community-chat-toolbar { background: linear-gradient(100deg, var(--secondary), var(--muted) 65%); }
        .community-rail-active, .community-ai-avatar, .community-send-button:not(:disabled) { box-shadow: 0 5px 15px -4px color-mix(in srgb, var(--primary) 45%, transparent); }
        .community-ai-avatar { background: linear-gradient(135deg, var(--primary), color-mix(in srgb, var(--primary) 80%, var(--secondary))); }
        .community-room-active { box-shadow: 0 5px 15px -7px color-mix(in srgb, var(--primary) 20%, transparent); }
        .community-thread-header { box-shadow: 0 8px 18px -15px color-mix(in srgb, var(--primary) 22%, transparent); }
        .community-bubble { box-shadow: 0 3px 14px -6px color-mix(in srgb, var(--night) 13%, transparent); }
        .community-ai-bubble { background: linear-gradient(120deg, var(--secondary), color-mix(in srgb, var(--secondary) 35%, var(--background))); box-shadow: 0 4px 18px -10px color-mix(in srgb, var(--primary) 24%, transparent); }
        .community-own-bubble { background: linear-gradient(130deg, var(--primary), color-mix(in srgb, var(--primary) 88%, var(--secondary))); box-shadow: 0 6px 15px -8px var(--primary); }
        .community-composer { box-shadow: 0 -10px 24px -20px color-mix(in srgb, var(--primary) 22%, transparent); }
        .community-send-button:not(:disabled):hover svg { transform: translate(1px, -1px); }
        .community-send-button svg { transition: transform .2s ease; }
        .community-live-dot { animation: community-presence 3s ease-in-out infinite; }
        .community-event-panel { background: radial-gradient(ellipse at 12% 0%, color-mix(in srgb,var(--secondary) 80%,transparent),transparent 70%),var(--background); box-shadow: 0 20px 65px -30px color-mix(in srgb,var(--primary) 24%,transparent),inset 0 1px 0 var(--background); transition: box-shadow .5s ease; }
        .community-event-panel[data-joined="true"] { box-shadow: inset 0 1px 0 color-mix(in srgb, var(--lime) 45%, transparent), 0 18px 65px -30px color-mix(in srgb, var(--lime) 30%, transparent); }
        .community-event-poster { box-shadow: 0 12px 28px -18px color-mix(in srgb, var(--lime) 65%, transparent); background-image: radial-gradient(ellipse at 10% 0%, color-mix(in srgb, var(--background) 50%, transparent), transparent 60%); }
        .community-poster-light { background: linear-gradient(115deg, transparent 30%, color-mix(in srgb, var(--background) 25%, transparent) 48%, transparent 65%); transform: translateX(-100%); animation: community-light-pass 8s ease-in-out infinite; }
        .community-event-art { box-shadow: 0 20px 30px -18px color-mix(in srgb, var(--primary) 22%, transparent), inset 0 1px 0 color-mix(in srgb, var(--background) 18%, transparent); }
        .community-member-avatar { animation: community-avatar-float 5s ease-in-out infinite; box-shadow: 0 4px 10px color-mix(in srgb, var(--primary) 15%, transparent); }
        .community-join-button { box-shadow: 0 8px 26px -14px color-mix(in srgb, var(--lime) 65%, transparent); }
        .community-join-button::before { content: ""; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(110deg, transparent 20%, color-mix(in srgb, var(--background) 60%, transparent) 50%, transparent 80%); transform: translateX(-120%); animation: community-light-pass 6s ease-in-out infinite; }
        .community-event-panel[data-joined="true"] .community-join-button::before { opacity: 0; }
        .community-spark { opacity: 0; animation: community-join-spark .85s cubic-bezier(.16, 1, .3, 1) both; }
        @keyframes community-aurora-drift { to { transform: translate3d(45px, -40px, 0) scale(1.12); opacity: 1; } }
        @keyframes community-presence { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--primary) 20%, transparent); } 50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--primary) 0%, transparent); } }
        @keyframes community-light-pass { 0%, 55% { transform: translateX(-120%); } 85%, 100% { transform: translateX(120%); } }
        @keyframes community-avatar-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
        @keyframes community-join-spark { 0% { opacity: 0; transform: translateY(20px) scale(.4); } 30% { opacity: .85; } 100% { opacity: 0; transform: translateY(-30px) scale(1.2); } }
        @keyframes community-dot { 0%, 60%, 100% { opacity: .35; transform: translateY(0); } 30% { opacity: 1; transform: translateY(-3px); } }
        @keyframes community-event-float { 0%, 100% { transform: translateY(0) rotate(-12deg); } 50% { transform: translateY(-5px) rotate(-6deg); } }
        .community-event-art { animation: community-event-float 6s ease-in-out infinite; }
        .community-dot { animation: community-dot 1.3s ease-in-out infinite; }
        .community-scene[data-paused="true"] :is(.community-dot, .community-event-art, .community-aurora, .community-live-dot, .community-member-avatar, .community-poster-light, .community-spark, .ui-gt__fill),
        .community-scene[data-paused="true"] .community-join-button::before { animation-play-state: paused; }
        @media (prefers-reduced-motion: reduce) {
          .community-scene :is(.community-dot, .community-event-art, .community-aurora, .community-live-dot, .community-member-avatar, .community-poster-light, .community-spark), .community-join-button::before { animation: none; }
          .community-event-panel, .community-send-button svg { transition: none; }
        }
      `;
