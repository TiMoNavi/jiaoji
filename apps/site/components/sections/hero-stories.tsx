import {
  ArrowDown,
  BookOpen,
  Camera,
  Code2,
  Coffee,
  Dices,
  FlaskConical,
  Footprints,
  GraduationCap,
  MessagesSquare,
  Palette,
  Presentation,
  Sprout,
  type LucideIcon,
} from "lucide-react";

function scene(icon: LucideIcon, title: string, detail: string, lime = false) {
  return { icon, title, detail, lime };
}
type Story = ReturnType<typeof scene>;

const build = scene(Code2, "黑客松组队", "为旅行助手找一位设计搭档");
const forum = scene(MessagesSquare, "论坛交流", "和听众聊聊刚才的圆桌话题", true);
const books = scene(BookOpen, "读书会破冰", "用一段喜欢的摘录开场");
const walk = scene(Footprints, "城市漫步", "和同行的人一起探访老街");
const demo = scene(Presentation, "项目路演", "邀请同行试用第一版原型");
const photo = scene(Camera, "摄影工坊", "交换同一条街的不同视角");
const create = scene(Palette, "创作营看展", "和作者聊聊作品背后的故事", true);
const study = scene(FlaskConical, "学术年会", "认识研究相近课题的同行");
const game = scene(Dices, "桌游聚会", "给新手凑一桌轻松的游戏");
const talk = scene(Coffee, "茶歇小聚", "约同场伙伴喝杯咖啡");
const school = scene(GraduationCap, "校友沙龙", "向跨行的校友请教经验");
const garden = scene(Sprout, "社区共创", "和邻居一起规划屋顶花园");

export const lanes = [
  { items: [build, walk, school, forum, garden, demo], speed: 25, phase: 0.09, compact: true },
  { items: [study, photo, create, game, talk, books], speed: 34, phase: 0.28, compact: false },
  { items: [create, books, study, walk, talk, garden], speed: 21, phase: 0.14, compact: true },
  { items: [photo, build, school, game, forum, demo], speed: 30, phase: 0.42, compact: false },
  { items: [game, study, walk, books, forum, photo], speed: 23, phase: 0.22, compact: true },
  { items: [demo, garden, create, build, school, talk], speed: 38, phase: 0.6, compact: true },
  { items: [school, demo, forum, garden, build, walk], speed: 18, phase: 0.75, compact: true },
];

export function StoryCard({ story, compact }: { story: Story; compact: boolean }) {
  const Icon = story.icon;
  return (
    <div
      className={
        "hero-story " +
        (compact ? "hero-story-compact" : "hero-story-featured") +
        (story.lime ? " hero-story-lime" : "")
      }
    >
      <Icon className="hero-story-icon" strokeWidth={1.8} aria-hidden="true" />
      <div className="hero-story-copy">
        <p>{story.title}</p>
        {!compact && <span>{story.detail}</span>}
      </div>
    </div>
  );
}

export function StoryPreview() {
  return (
    <div className="hero-proof relative z-10 mx-auto text-center">
      <figure>
        <figcaption>活动场景示例</figcaption>
        <ul>
          {[build, forum, books].map(({ title, icon: Icon }) => (
            <li key={title}>
              <Icon size={16} aria-hidden="true" />
              {title}
            </li>
          ))}
        </ul>
      </figure>
      <a href="#people" className="hero-scroll">
        <span>看看同场伙伴</span>
        <ArrowDown size={16} aria-hidden="true" />
      </a>
    </div>
  );
}
