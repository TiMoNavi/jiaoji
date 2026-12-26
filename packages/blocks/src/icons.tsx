import { Sparkles, icons as LUCIDE, type LucideIcon } from "lucide-react";

/** 由文字生成稳定的色相，让没有图的地方也各有各的样子 */
export function hueOf(seed: string): number {
  let h = 7;
  for (const ch of seed) h = (h * 33 + ch.charCodeAt(0)) % 360;
  return h;
}

/** 紫色线条图标（文档式排版里不加方块底），摘要、合作方式共用 */
export function IconTile({ name }: { name?: string; tone?: "lime" | "solid" }) {
  return (
    <span className="jp-ico">
      <Icon name={name} size={24} />
    </span>
  );
}

/* --------------------------------- 图标 --------------------------------- */

/**
 * 图标按名字解析，来源是 lucide 的全部图标（约 1700 个）：
 * 1. 直接是 lucide 图标名（kebab-case 或 PascalCase，如 "bike"、"cooking-pot"）；
 * 2. 常用别名和中文关键词（“骑行”“黑胶”“露营”……），按包含关系匹配；
 * 3. 都不认识时，按文字稳定地挑一个中性图标，不再千篇一律地用同一个。
 */
const ALIASES: [RegExp, string][] = [
  [/骑行|自行车|单车|cycl|bike/i, "Bike"],
  [/黑胶|唱片|vinyl/i, "Disc3"],
  [/做饭|烹饪|厨|烘焙|cook/i, "CookingPot"],
  [/咖啡|coffee/i, "Coffee"],
  [/茶/, "CupSoda"],
  [/酒|wine|beer/i, "Wine"],
  [/美食|吃|food/i, "Utensils"],
  [/电影|影视|film|movie/i, "Clapperboard"],
  [/摄影|拍照|相机|camera|photo/i, "Camera"],
  [/吉他|guitar/i, "Guitar"],
  [/音乐|乐队|唱歌|music|band/i, "Music"],
  [/播客|podcast|mic/i, "Mic"],
  [/跑步|马拉松|run/i, "Footprints"],
  [/健身|力量|举铁|gym|sport|运动/i, "Dumbbell"],
  [/游泳|swim/i, "Waves"],
  [/徒步|登山|户外|outdoor|hik/i, "Mountain"],
  [/露营|camp/i, "Tent"],
  [/滑雪|ski/i, "Snowflake"],
  [/旅行|旅游|旅|travel|plane/i, "Plane"],
  [/阅读|读书|书|book/i, "BookOpen"],
  [/写作|写字|博客|writ/i, "PenLine"],
  [/游戏|电玩|game/i, "Gamepad2"],
  [/桌游|棋|dice/i, "Dices"],
  [/绘画|画画|插画|draw|paint/i, "Palette"],
  [/设计|design/i, "PenTool"],
  [/手工|木工|diy|craft/i, "Hammer"],
  [/园艺|植物|花|plant/i, "Sprout"],
  [/宠物|猫|狗|pet/i, "PawPrint"],
  [/瑜伽|冥想|yoga/i, "Flower2"],
  [/编程|代码|开发|code/i, "Code"],
  [/开源|open.?source/i, "GitBranch"],
  [/硬件|嵌入式|单片机|电路|chip|esp32/i, "Cpu"],
  [/机器人|robot/i, "Bot"],
  [/ai|智能|模型|算法/i, "Brain"],
  [/数据|data/i, "Database"],
  [/投资|理财|股票|invest/i, "TrendingUp"],
  [/营销|增长|品牌|marketing/i, "Megaphone"],
  [/创业|启动|startup|rocket/i, "Rocket"],
  [/学习|学校|大学|school/i, "GraduationCap"],
  [/直播|视频|video|live/i, "Video"],
  [/展会|演讲|分享|expo|talk/i, "Presentation"],
  [/社群|社区|朋友|users|community/i, "Users"],
  [/合作|共创|handshake|collab/i, "Handshake"],
  [/咨询|顾问|consult/i, "MessagesSquare"],
  [/邮件|mail/i, "Mail"],
  [/地图|map/i, "Map"],
  [/github/i, "Github"],
  [/linkedin/i, "Linkedin"],
  [/twitter|^x$/i, "Twitter"],
  [/youtube|油管/i, "Youtube"],
  [/instagram/i, "Instagram"],
  [/figma/i, "Figma"],
  [/notion/i, "NotebookPen"],
  [/小红书|xiaohongshu|xhs/i, "BookHeart"],
  [/bilibili|b站|哔哩/i, "Tv"],
  [/知乎|zhihu/i, "MessageCircleQuestionMark"],
  [/微博|weibo/i, "Newspaper"],
  [/微信|wechat/i, "MessageCircle"],
  [/网站|主页|web|site/i, "Globe"],
  [/now|现在/i, "Rocket"],
  [/offer|能给/i, "Handshake"],
  [/purpose|这次来/i, "Target"],
  [/place|地点/i, "MapPin"],
  [/work|工作/i, "Briefcase"],
  [/idea|想法/i, "Lightbulb"],
  [/explore|探索/i, "Compass"],
  [/check/i, "Check"],
  [/out/i, "ArrowUpRight"],
];
const NEUTRAL = ["Star", "Shapes", "Compass", "Leaf", "Gem", "Puzzle", "Lightbulb", "Heart"];
const LIB = LUCIDE as unknown as Record<string, LucideIcon>;

function pascal(name: string): string {
  return name
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join("");
}

/** 解析成 lucide 的图标名（PascalCase）；认不出时按文字稳定地挑一个中性图标名 */
export function resolveIconName(name?: string): string {
  const raw = (name ?? "").trim();
  if (!raw) return "Sparkles";
  for (const key of [raw, pascal(raw), pascal(raw.toLowerCase())]) {
    if (LIB[key]) return key;
  }
  for (const [re, target] of ALIASES) {
    if (re.test(raw) && LIB[target]) return target;
  }
  return NEUTRAL[hueOf(raw) % NEUTRAL.length]!;
}

export function resolveIcon(name?: string): LucideIcon {
  return LIB[resolveIconName(name)] ?? Sparkles;
}

/** 尺寸按 --u（页面缩放单位）换算，缩放页面时图标跟着等比变化 */
export function Icon({ name, size = 18 }: { name?: string; size?: number }) {
  const Cmp = resolveIcon(name);
  const dim = `calc(${size} * var(--u, 1px))`;
  return (
    <Cmp
      strokeWidth={1.75}
      aria-hidden="true"
      style={{ width: dim, height: dim }}
      width={size}
      height={size}
    />
  );
}
