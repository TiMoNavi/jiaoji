import {
  ArrowDown,
  Check,
  CheckCheck,
  Clock3,
  Code2,
  Lightbulb,
  MapPin,
  Sparkles,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { BlurCrossfade } from "@/components/effects/blur-crossfade";
import { MaterialSurface } from "@/components/effects/material-surface";
import type { RecommendedPerson } from "./demo";

type PersonProps = { person: RecommendedPerson };
type AnimatedNotes = PersonProps & { motionPaused: boolean };

function ProjectIntroduction({ person }: PersonProps) {
  return (
    <>
      <div className="mb-5 flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Lightbulb className="size-4 text-primary" aria-hidden="true" />
        TA 正在想的事
      </div>
      <Badge
        variant="secondary"
        className="mb-4 h-auto w-fit rounded-full px-3 py-1.5 text-[11px] font-normal"
      >
        {person.projectTag}
      </Badge>
      <h3 className="font-heading text-[24px] leading-[1.4] font-semibold tracking-[-0.02em]">
        {person.project}
      </h3>
      <p className="mt-4 text-sm leading-[1.9] text-body">{person.projectIntro}</p>
    </>
  );
}

function ProjectExchange({ person }: PersonProps) {
  return (
    <div className="recommendation-exchange my-7 grid grid-cols-1 gap-3 py-2">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
          <Code2 className="size-4" aria-hidden="true" />
        </span>
        <div>
          <p className="mb-1.5 text-[11px] text-muted-foreground">TA 可以带来</p>
          <p className="text-[13px] font-medium leading-5">{person.contribution}</p>
        </div>
      </div>
      <div className="ml-3.5 text-primary/35">
        <ArrowDown className="size-3" aria-hidden="true" />
      </div>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-lime text-foreground">
          <Users className="size-4" aria-hidden="true" />
        </span>
        <div>
          <p className="mb-1.5 text-[11px] text-muted-foreground">期待和你一起</p>
          <p className="text-[13px] font-medium leading-5">{person.need}</p>
        </div>
      </div>
    </div>
  );
}

function ProjectExperience({ person }: PersonProps) {
  return (
    <dl className="flex flex-col gap-5 text-[12px]">
      <div className="flex gap-3">
        <Clock3 className="mt-0.5 size-4 shrink-0 text-primary/65" aria-hidden="true" />
        <div>
          <dt className="text-muted-foreground">可投入时间</dt>
          <dd className="mt-1 font-medium leading-5 text-body">{person.time}</dd>
        </div>
      </div>
      <div className="flex gap-3">
        <CheckCheck className="mt-0.5 size-4 shrink-0 text-primary/65" aria-hidden="true" />
        <div>
          <dt className="text-muted-foreground">项目经历</dt>
          <dd className="mt-1 font-medium leading-5 text-body">{person.evidence}</dd>
        </div>
      </div>
    </dl>
  );
}

export function RecommendationStory({ person, motionPaused }: AnimatedNotes) {
  return (
    <div className="recommendation-story min-w-0 px-2 py-5 sm:px-4 lg:px-0 lg:py-7">
      <BlurCrossfade
        id={person.name}
        duration={motionPaused ? 0 : 440}
        blur={motionPaused ? 0 : 7}
        morph="none"
        className="h-full [&>.ui-bx__layer]:h-full"
      >
        <div className="flex h-full min-w-0 flex-col">
          <ProjectIntroduction person={person} />
          <ProjectExchange person={person} />
          <ProjectExperience person={person} />
          <p className="mt-auto flex items-center gap-1.5 pt-7 text-[11px] text-muted-foreground">
            <MapPin className="size-3" aria-hidden="true" />
            你们都在「周末造物场」
          </p>
        </div>
      </BlurCrossfade>
    </div>
  );
}

function Reasons({ person }: PersonProps) {
  return (
    <div className="flex flex-col gap-7">
      {person.reasons.map((reason) => (
        <div key={reason.title} className="flex items-start gap-3">
          <span className="mt-1 flex size-[18px] shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
            <Check className="size-3" aria-hidden="true" />
          </span>
          <div>
            <h4 className="text-[13px] font-semibold leading-6 text-foreground">{reason.title}</h4>
            <p className="mt-2 text-[13px] leading-[23px] text-body sm:text-[12px] sm:leading-[22px]">
              {reason.text}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

function Opener({ person }: PersonProps) {
  return (
    <>
      <div className="recommendation-opener mt-8 pl-4">
        <p className="mb-2.5 text-[11px] font-medium text-primary">不如从这句话开始</p>
        <p className="text-[13px] leading-[23px] text-body sm:text-[12px] sm:leading-[22px]">
          “{person.opener}”
        </p>
      </div>
      <p className="mt-auto pt-6 text-[11px] leading-5 text-muted-foreground">
        基于已确认资料与本次活动偏好。
        <br />
        理由供你参考，合不合拍，聊过才知道。
      </p>
    </>
  );
}

export function RecommendationReasons({ person, motionPaused }: AnimatedNotes) {
  return (
    <MaterialSurface className="recommendation-reasons min-w-0">
      <aside
        className="relative flex h-full min-w-0 flex-col rounded-[24px] bg-muted p-6 text-foreground sm:p-8 lg:p-6 xl:p-7"
        aria-label="AI 推荐理由"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -top-12 right-0 size-44 rounded-full bg-primary/10 blur-[55px]"
        />
        <div className="relative mb-8 flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-lime text-night">
            <Sparkles className="size-[19px]" aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-sm font-semibold leading-6">为什么想让你们认识</h3>
            <p className="mt-0.5 text-[11px] text-muted-foreground">AI 推荐理由 · 示例</p>
          </div>
        </div>
        <BlurCrossfade
          id={person.name}
          duration={motionPaused ? 0 : 460}
          blur={motionPaused ? 0 : 6}
          morph="none"
          className="relative flex-1 [&>.ui-bx__layer]:h-full"
        >
          <div className="flex h-full flex-col">
            <Reasons person={person} />
            <Opener person={person} />
          </div>
        </BlurCrossfade>
      </aside>
    </MaterialSurface>
  );
}
