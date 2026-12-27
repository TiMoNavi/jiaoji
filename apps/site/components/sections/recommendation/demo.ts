import { useEffect, useRef, useState } from "react";
import { useInView } from "motion/react";
import { useMotionPreference } from "@jiaoji/web-kit/components/motion-preference";

export const people = [
  {
    name: "林小满",
    english: "Xiaoman",
    image: "/avatars/default-circle.png",
    role: "前端开发",
    location: "上海",
    intro: "把复杂的问题，做成简单好用的界面。",
    skills: ["React", "TypeScript", "前端交互"],
    looking: "对 AI 应用感兴趣的搭档",
    project: "一个能听懂碎碎念的旅行助手",
    projectIntro: "把「想找个安静的小店坐坐」这样的随口一说，变成一段刚好适合你的行程。",
    projectTag: "AI + 旅行",
    contribution: "我来做界面和地图交互",
    need: "一起打通 AI 理解与规划",
    time: "周末两天，全程投入",
    evidence: "做过可交互的旅行路线原型",
    reasons: [
      {
        title: "让能力接得起来",
        text: "小满擅长 React 与界面交互，期待和熟悉 AI 应用的你一起打通完整体验。",
      },
      {
        title: "关心同一种体验",
        text: "你们都想让 AI 解决日常的小麻烦，旅行是一个可以马上试试的场景。",
      },
      {
        title: "留得出一起做的时间",
        text: "小满可以投入整个周末，适合先和你完成一个能现场演示的小版本。",
      },
    ],
    opener: "如果旅行助手能听懂一句话，你最想对它说什么？",
  },
  {
    name: "许知夏",
    english: "Zoe",
    image: "/avatars/default-circle.png",
    role: "产品设计",
    location: "杭州",
    intro: "在意每一次点击，也在意屏幕另一边的人。",
    skills: ["Figma", "用户研究", "交互设计"],
    looking: "愿意一起打磨体验的开发者",
    project: "给独居生活，多一点安心",
    projectIntro: "做一个轻量的日常报平安工具，让一个人生活的人，在需要时能联系到信任的朋友。",
    projectTag: "日常陪伴",
    contribution: "我来梳理需求和交互流程",
    need: "一起把原型做成可用产品",
    time: "本次活动全程参与",
    evidence: "有从用户访谈到交互原型的经验",
    reasons: [
      {
        title: "刚好补上彼此的一块",
        text: "你负责工程实现，知夏擅长研究与交互，可以一起把模糊的想法做清楚。",
      },
      {
        title: "从一个真实需求开始",
        text: "你们都希望做一个真的有人会用的小产品，而不止是一段技术展示。",
      },
      { title: "可以一起打磨细节", text: "知夏全程参加这次活动，有时间与你并肩试用、讨论和改进。" },
    ],
    opener: "关于一个人生活，你最想先解决哪个小麻烦？",
  },
  {
    name: "唐可",
    english: "Keke",
    image: "/avatars/default-circle.png",
    role: "创意开发",
    location: "苏州",
    intro: "让代码有一点好玩，也有一点温度。",
    skills: ["Three.js", "Web", "互动体验"],
    looking: "视觉设计和声音创作伙伴",
    project: "把城市里的声音，种成花园",
    projectIntro: "收集风声、车流和街角的日常，让每一段声音长成可以触碰的小景观。",
    projectTag: "声音 × 互动",
    contribution: "我来实现 Web 互动和动效",
    need: "一起探索视觉与声音表达",
    time: "两天活动，晚上也可以聊",
    evidence: "做过基于 Three.js 的互动作品",
    reasons: [
      {
        title: "给想象找一个出口",
        text: "你的视觉或声音想法，可以和唐可的创意开发经验一起变成可交互的作品。",
      },
      {
        title: "都愿意试一点新东西",
        text: "你们关注的不只是功能，也希望作品能让人停下来，多感受一会儿。",
      },
      {
        title: "有相近的协作节奏",
        text: "唐可愿意在活动之外继续讨论，适合和你边做边试，把细节慢慢磨出来。",
      },
    ],
    opener: "如果给这座城市留下一段声音，你会选哪一段？",
  },
] as const;
export type RecommendedPerson = (typeof people)[number];

function useAutoplay(
  playing: boolean,
  setDirection: (next: number) => void,
  setIndex: (update: (current: number) => number) => void,
) {
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      if (document.hidden || document.documentElement.dataset.motion === "paused") return;
      setDirection(1);
      setIndex((current) => (current + 1) % people.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [playing]);
}

function usePlaybackState() {
  const [autoplay, setAutoplay] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [interested, setInterested] = useState<string[]>([]);
  const sectionRef = useRef<HTMLElement>(null);
  const inView = useInView(sectionRef, { amount: 0.3 });
  const { reduced: reducedMotion, paused: globalPaused } = useMotionPreference();
  const motionPaused = Boolean(reducedMotion) || globalPaused;
  const playing = autoplay && !hovered && !focused && !motionPaused && inView;
  return {
    autoplay,
    setAutoplay,
    setHovered,
    setFocused,
    interested,
    setInterested,
    sectionRef,
    motionPaused,
    playing,
  };
}

export function useRecommendationDemo() {
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const playback = usePlaybackState();
  const { setAutoplay, interested, setInterested, playing } = playback;
  const person = people[index];
  const liked = interested.includes(person.name);
  useAutoplay(playing, setDirection, setIndex);

  function selectPerson(next: number, nextDirection = 1) {
    setAutoplay(false);
    setDirection(nextDirection);
    setIndex((next + people.length) % people.length);
  }

  function toggleInterest() {
    setAutoplay(false);
    setInterested((current) =>
      liked ? current.filter((name) => name !== person.name) : [...current, person.name],
    );
  }
  return {
    index,
    direction,
    ...playback,
    person,
    liked,
    selectPerson,
    toggleInterest,
  };
}
export type RecommendationDemo = ReturnType<typeof useRecommendationDemo>;
