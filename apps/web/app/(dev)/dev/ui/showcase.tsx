"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { ArrowDown, ArrowRight, FileText, Globe2, Pause, Play, Sparkles } from "lucide-react";
import {
  AiCompanion,
  AnimatedSelection,
  BlurCrossfade,
  GradientFloor,
  GradientText,
  GridBackground,
  HeroBeams,
  KineticHeading,
  KitMarquee,
  MaterialSurface,
  ModelWheel,
  MotionPreferenceProvider,
  ProfileOrbit,
  RoleWheel,
  TextReveal,
  TiltCard,
  aiCompanionLabels,
  useMotionPreference,
} from "@jiaoji/motion";
import type { AiCompanionState } from "@jiaoji/motion";
import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  IllustratedAvatar,
  Input,
  Label,
  illustratedPortraits,
} from "@jiaoji/ui";

const stories = [
  "两个人的第一个 commit",
  "把周末的点子做出来",
  "找到一起做原型的搭档",
  "设计和开发碰到一起",
  "同一场活动，新的队友",
];

const sourceOptions = [
  { id: "github", label: "GitHub" },
  { id: "resume", label: "简历" },
  { id: "portfolio", label: "作品" },
];

const wheelModels = ["DeepSeek", "Qwen", "GPT"].map((name) => ({
  name,
  color: "var(--primary)",
  viewBox: "0 0 24 24",
  d: "M12 3 21 12 12 21 3 12Z",
}));

function Story({ index, featured = false }: { index: number; featured?: boolean }) {
  return (
    <div className="showcase-story" data-featured={featured || undefined}>
      <div className="showcase-story-avatars">
        <IllustratedAvatar portrait={index} className="size-7" />
        <IllustratedAvatar portrait={index + 1} className="size-7" />
      </div>
      <span>{stories[index]}</span>
      <Sparkles className="size-4 text-primary" aria-hidden />
    </div>
  );
}

function Example({ name, children, id }: { name: string; children: ReactNode; id?: string }) {
  return (
    <div id={id} className="showcase-example">
      <h3>{name}</h3>
      {children}
    </div>
  );
}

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

function ShowcaseContent() {
  const [source, setSource] = useState("github");
  const [companion, setCompanion] = useState<AiCompanionState>("idle");

  return (
    <>
      <a href="#preview" className="showcase-skip">
        跳到设计预览
      </a>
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

      <main id="preview">
        <section className="showcase-stage" aria-labelledby="preview-title">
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

        <section id="components" className="showcase-section" aria-labelledby="components-title">
          <h2 id="components-title">基础组件</h2>
          <div className="showcase-examples">
            <Example name="按钮与对话框">
              <div className="flex flex-wrap gap-3">
                <Dialog>
                  <DialogTrigger asChild>
                    <Button type="button">打开对话框</Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogTitle>个人介绍</DialogTitle>
                    <DialogDescription>编辑你在活动主页上展示的称呼。</DialogDescription>
                    <Label htmlFor="profile-name">称呼</Label>
                    <Input id="profile-name" placeholder="输入称呼" />
                  </DialogContent>
                </Dialog>
                <Button type="button" variant="secondary" onClick={() => setCompanion("thinking")}>
                  试用助手状态
                </Button>
              </div>
            </Example>
            <Example name="输入">
              <div className="grid max-w-xs gap-3">
                <Label htmlFor="portfolio">作品链接</Label>
                <Input id="portfolio" type="url" placeholder="https://example.com" />
              </div>
            </Example>
            <Example name="标签与头像">
              <div className="mb-4 flex flex-wrap gap-2">
                <Badge>设计</Badge>
                <Badge variant="secondary">原型</Badge>
                <Badge variant="lime">待确认</Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Avatar size="lg">
                  <AvatarFallback>交</AvatarFallback>
                </Avatar>
                {illustratedPortraits.map((item, index) => (
                  <IllustratedAvatar key={item.background} portrait={index} className="size-8" />
                ))}
              </div>
            </Example>
            <Example name="卡片">
              <Card className="max-w-sm">
                <CardHeader>
                  <CardTitle>林遥</CardTitle>
                  <CardDescription>交互设计</CardDescription>
                </CardHeader>
                <CardContent>在做一个开源地图工具，想认识有数据可视化经验的人。</CardContent>
              </Card>
            </Example>
          </div>
        </section>

        <section id="motion" className="showcase-section" aria-labelledby="motion-title">
          <h2 id="motion-title">动效</h2>
          <div className="showcase-examples">
            <Example name="错峰标题">
              <KineticHeading first="简历里的项目" second="可以从这里聊起" />
            </Example>
            <Example name="逐字显现">
              <TextReveal
                text="一场活动，从一句你好开始。"
                by="char"
                className="text-xl font-semibold"
              />
            </Example>
            <Example name="流动渐变文字">
              <span className="font-heading text-3xl font-semibold">
                <GradientText colors={["#5b3df5", "#4530c7", "#6d54f3"]}>Team Matcher</GradientText>
              </span>
            </Example>
            <Example name="柔焦切换">
              <div className="flex flex-wrap gap-2">
                {sourceOptions.map((item) => (
                  <Button
                    key={item.id}
                    type="button"
                    variant={item.id === source ? "default" : "secondary"}
                    aria-pressed={item.id === source}
                    onClick={() => setSource(item.id)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
              <BlurCrossfade id={source} morph="none" className="mt-4 text-body">
                {sourceOptions.find((item) => item.id === source)?.label}
              </BlurCrossfade>
            </Example>
            <Example name="磨砂材质">
              <MaterialSurface className="showcase-material">
                <FileText aria-hidden />
                <span>个人介绍</span>
              </MaterialSurface>
            </Example>
            <Example name="倾斜卡片">
              <TiltCard maxTilt={5}>
                <div className="showcase-material">
                  <Globe2 aria-hidden />
                  <span>作品集</span>
                </div>
              </TiltCard>
            </Example>
            <Example name="悬浮卡片带">
              <KitMarquee>
                {stories.map((story, index) => (
                  <Story key={story} index={index} />
                ))}
              </KitMarquee>
            </Example>
            <Example name="光束">
              <div className="showcase-effect">
                <HeroBeams />
              </div>
            </Example>
            <Example name="网格">
              <div className="showcase-effect">
                <GridBackground className="showcase-grid" />
              </div>
            </Example>
            <Example name="渐变底光">
              <div className="showcase-effect">
                <GradientFloor className="showcase-floor" />
              </div>
            </Example>
            <Example name="模型滚轮">
              <ModelWheel
                models={wheelModels}
                label="DeepSeek、Qwen、GPT"
                className="people-role-wheel"
              />
            </Example>
            <Example name="角色滚轮">
              <RoleWheel />
            </Example>
            <Example name="选中态滑动">
              <div className="showcase-selection" role="group" aria-label="资料来源">
                <AnimatedSelection value={source}>
                  {sourceOptions.map((item) => (
                    <Button
                      key={item.id}
                      data-id={item.id}
                      type="button"
                      variant="ghost"
                      aria-pressed={source === item.id}
                      onClick={() => setSource(item.id)}
                    >
                      {item.label}
                    </Button>
                  ))}
                </AnimatedSelection>
              </div>
            </Example>
            <Example name="资料轨道">
              <div className="showcase-orbit">
                <ProfileOrbit activeSource={source} />
              </div>
            </Example>
          </div>
        </section>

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
