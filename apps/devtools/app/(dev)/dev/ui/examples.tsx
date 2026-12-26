import type { ReactNode } from "react";
import { FileText, Globe2, Sparkles } from "lucide-react";
import {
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
  ProfileOrbit,
  RoleWheel,
  TextReveal,
  TiltCard,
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

export const stories = [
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

export function Story({ index, featured = false }: { index: number; featured?: boolean }) {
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

function buttonExample(setCompanion: (value: AiCompanionState) => void) {
  return (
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
  );
}

function badgeExample() {
  return (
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
  );
}

export function controlExamples(setCompanion: (value: AiCompanionState) => void) {
  return (
    <section id="components" className="showcase-section" aria-labelledby="components-title">
      <h2 id="components-title">基础组件</h2>
      <div className="showcase-examples">
        {buttonExample(setCompanion)}
        <Example name="输入">
          <div className="grid max-w-xs gap-3">
            <Label htmlFor="portfolio">作品链接</Label>
            <Input id="portfolio" type="url" placeholder="https://example.com" />
          </div>
        </Example>
        {badgeExample()}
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
  );
}

function crossfadeExample(source: string, setSource: (value: string) => void) {
  return (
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
  );
}

function materialExample() {
  return (
    <Example name="磨砂材质">
      <MaterialSurface className="showcase-material">
        <FileText aria-hidden />
        <span>个人介绍</span>
      </MaterialSurface>
    </Example>
  );
}

function tiltExample() {
  return (
    <Example name="倾斜卡片">
      <TiltCard maxTilt={5}>
        <div className="showcase-material">
          <Globe2 aria-hidden />
          <span>作品集</span>
        </div>
      </TiltCard>
    </Example>
  );
}

function marqueeExample() {
  return (
    <Example name="悬浮卡片带">
      <KitMarquee>
        {stories.map((story, index) => (
          <Story key={story} index={index} />
        ))}
      </KitMarquee>
    </Example>
  );
}

function beamExample() {
  return (
    <Example name="光束">
      <div className="showcase-effect">
        <HeroBeams />
      </div>
    </Example>
  );
}

function gridExample() {
  return (
    <Example name="网格">
      <div className="showcase-effect">
        <GridBackground className="showcase-grid" />
      </div>
    </Example>
  );
}

function gradientExample() {
  return (
    <Example name="渐变底光">
      <div className="showcase-effect">
        <GradientFloor className="showcase-floor" />
      </div>
    </Example>
  );
}

function modelExample() {
  return (
    <Example name="模型滚轮">
      <ModelWheel models={wheelModels} label="DeepSeek、Qwen、GPT" className="people-role-wheel" />
    </Example>
  );
}

function selectionExample(source: string, setSource: (value: string) => void) {
  return (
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
  );
}

function textRevealExample() {
  return (
    <Example name="逐字显现">
      <TextReveal text="一场活动，从一句你好开始。" by="char" className="text-xl font-semibold" />
    </Example>
  );
}

export function motionExamples(source: string, setSource: (value: string) => void) {
  return (
    <section id="motion" className="showcase-section" aria-labelledby="motion-title">
      <h2 id="motion-title">动效</h2>
      <div className="showcase-examples">
        <Example name="错峰标题">
          <KineticHeading first="简历里的项目" second="可以从这里聊起" />
        </Example>
        {textRevealExample()}
        <Example name="流动渐变文字">
          <span className="font-heading text-3xl font-semibold">
            <GradientText colors={["#5b3df5", "#4530c7", "#6d54f3"]}>Team Matcher</GradientText>
          </span>
        </Example>
        {crossfadeExample(source, setSource)}
        {materialExample()}
        {tiltExample()}
        {marqueeExample()}
        {beamExample()}
        {gridExample()}
        {gradientExample()}
        {modelExample()}
        <Example name="角色滚轮">
          <RoleWheel />
        </Example>
        {selectionExample(source, setSource)}
        <Example name="资料轨道">
          <div className="showcase-orbit">
            <ProfileOrbit activeSource={source} />
          </div>
        </Example>
      </div>
    </section>
  );
}
