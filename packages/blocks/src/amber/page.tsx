import type { ReactNode } from "react";
import { AmberRuntime } from "./runtime";
import { ProfilePortrait } from "./sections/photo";
import {
  About,
  Clouds,
  Collaboration,
  Contact,
  Cover,
  Experience,
  FeaturedProject,
  Life,
  Lists,
  Opening,
  Previews,
  Products,
  Quote,
  Stack,
  Stats,
  TextBlocks,
} from "./sections";
import { DEFAULT_ORDER, type AmberData, type AmberModule } from "./types";

export interface AmberPageProps {
  data: AmberData;
  /** page：原版整页预览。embedded：交给 ProfilePaper 按容器宽度排版。 */
  mode?: "page" | "embedded";
  /** 整页模式下带不带顶栏和目录栏。积木总览里只想看单个模块时关掉 */
  chrome?: boolean;
  order?: readonly AmberModule[];
  /** 词块少于这个数时退成标签行 */
  cloudMin?: number;
  /** 同一个文档里放多份页面时给每份一个不同的 id */
  rootId?: string;
}

interface TocEntry {
  id: string;
  label: string;
  sub?: boolean;
}

/** 左侧目录：每个栏目一行，“关于我”下面再列简介和“现在在做什么” */
function toc(data: AmberData, order: readonly AmberModule[]): TocEntry[] {
  const out: TocEntry[] = [];
  for (const m of order) {
    if (m === "opening" && data.opening) out.push({ id: "opening", label: "个人说明书首页" });
    if (m === "about" && data.about) {
      out.push({ id: "about", label: data.about.title });
      if (data.about.bioTitle) out.push({ id: "bio-intro", label: data.about.bioTitle, sub: true });
      if (data.about.current)
        out.push({ id: "current-work", label: data.about.current.title, sub: true });
    }
    if (m === "social" && data.social) out.push({ id: "social", label: data.social.title });
    if (m === "clouds") for (const c of data.clouds ?? []) out.push({ id: c.id, label: c.title });
    if (m === "experience" && data.experience)
      out.push({ id: "experience", label: data.experience.title });
    if (m === "education" && data.education)
      out.push({ id: "education", label: data.education.title });
    if (m === "cases" && data.cases) out.push({ id: "cases", label: data.cases.title });
    if (m === "featuredProject" && data.featuredProject)
      out.push({ id: "featured-project", label: data.featuredProject.title });
    if (m === "products" && data.products) out.push({ id: "products", label: data.products.title });
    if (m === "lists") for (const l of data.lists ?? []) out.push({ id: l.id, label: l.title });
    if (m === "collaboration" && data.collaboration)
      out.push({ id: "collaboration", label: data.collaboration.title });
    if (m === "stack" && data.stack) out.push({ id: "stack", label: data.stack.title });
    if (m === "text")
      for (const t of data.text ?? []) if (t.title) out.push({ id: t.id, label: t.title });
    if (m === "stats" && data.stats) out.push({ id: "stats", label: data.stats.title });
    if (m === "quote" && data.quote) out.push({ id: "quote", label: data.quote.title });
    if (m === "contact" && data.contact) out.push({ id: "contact", label: data.contact.title });
    if (m === "life" && data.life) out.push({ id: "life", label: data.life.title });
  }
  return out;
}

function sectionRenderers(
  data: AmberData,
  cloudMin: number,
  entries: TocEntry[],
  embedded: boolean,
): Record<AmberModule, () => ReactNode> {
  const has = (id: string) => entries.some((entry) => entry.id === id);
  return {
    opening: () => <Opening data={data} has={has} embedded={embedded} />,
    about: () => <About data={data} />,
    social: () => <Previews id="social" data={data} />,
    clouds: () => <Clouds data={data} min={cloudMin} />,
    experience: () => <Experience data={data} />,
    education: () => <Experience data={data} which="education" />,
    cases: () => <Previews id="cases" data={data} />,
    featuredProject: () => <FeaturedProject data={data} />,
    products: () => <Products data={data} />,
    lists: () => <Lists data={data} />,
    collaboration: () => <Collaboration data={data} />,
    stack: () => <Stack data={data} />,
    text: () => <TextBlocks data={data} />,
    stats: () => <Stats data={data} />,
    quote: () => <Quote data={data} />,
    contact: () => <Contact data={data} />,
    life: () => <Life data={data} />,
  };
}

function ChapterLinks({ entries }: { entries: TocEntry[] }) {
  return entries.map(({ id, label, sub }) => (
    <a key={id} href={`#${id}`} className={sub ? "rail-subsection" : undefined}>
      {label}
    </a>
  ));
}

type Navigation = { entries: TocEntry[]; embedded: boolean };

function NavigationLinks({ entries, embedded }: Navigation) {
  if (!embedded)
    return (
      <nav className="topbar-links" aria-label="顶部导航">
        {entries.some((e) => e.id === "experience") ? <a href="#experience">工作经历</a> : null}
        {entries.some((e) => e.id === "contact") ? <a href="#contact">联系我</a> : null}
      </nav>
    );
  if (entries.length < 2) return null;
  return (
    <details className="paper-contents">
      <summary>目录</summary>
      <nav aria-label="章节目录">
        <ChapterLinks entries={entries} />
      </nav>
    </details>
  );
}

function TopBar({ data, entries, embedded }: Navigation & { data: AmberData }) {
  return (
    <>
      <a className="skip-link" href="#main-content">
        跳到正文
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="signature" href={data.cover ? "#cover" : "#main-content"}>
            {embedded && !data.about && !data.cover ? (
              <ProfilePortrait media={data.logo} fallback={data.avatarUrls?.rect} />
            ) : null}
            <span>
              <strong title={data.name}>{data.name || "个人说明书"}</strong>
              {data.name ? <small>个人说明书</small> : null}
            </span>
          </a>
          <NavigationLinks entries={entries} embedded={embedded} />
        </div>
      </header>
    </>
  );
}

function TableOfContents({ entries }: { entries: TocEntry[] }) {
  return (
    <aside className="rail" id="sidebar">
      <nav aria-label="章节目录" id="contents">
        <ChapterLinks entries={entries} />
      </nav>
    </aside>
  );
}

function Chapters({
  data,
  order = DEFAULT_ORDER,
  cloudMin = 3,
  entries,
  embedded,
  chrome,
}: AmberPageProps & Navigation) {
  const render = sectionRenderers(data, cloudMin, entries, embedded);
  const empty = !data.cover && !entries.length && !data.text?.length;
  return (
    <div
      className="amber-main"
      id="main-content"
      role={embedded ? undefined : "main"}
      tabIndex={-1}
    >
      {empty && chrome ? (
        <p className="paper-state" role="status">
          暂时没有可查看的画像
        </p>
      ) : null}
      <Cover data={data} />
      {order.map((m) => (
        <FragmentKey key={m}>{render[m]()}</FragmentKey>
      ))}
    </div>
  );
}

// 只看当前读者能看到的栏目，不能因隐藏的经历、照片或草稿改变页面密度。
function briefFormat(data: AmberData, entries: TocEntry[]) {
  if (data.life?.photos.length || data.text?.length) return;
  if (entries.some(({ id }) => !["opening", "offers", "life", "contact"].includes(id))) return;
  const interests = data.life?.interests.length ?? 0;
  const offers = data.lists?.find(({ id }) => id === "offers")?.items.length ?? 0;
  if (interests + offers > 2) return;
  if (data.cover) return "intro";
  if (interests || offers) return "signature";
}

export function AmberPage({
  data,
  mode = "page",
  chrome = true,
  order = DEFAULT_ORDER,
  cloudMin = 3,
  rootId = "amber-root",
}: AmberPageProps) {
  const entries = toc(data, order);
  const embedded = mode === "embedded";
  const showChrome = chrome && (embedded || data.cover !== undefined);
  const brief = embedded ? briefFormat(data, entries) : undefined;
  const showContents = showChrome && entries.length > (brief ? 1 : 0);
  const chapters = { data, entries, order, cloudMin, embedded, chrome: showChrome };
  return (
    <div className="amber-fit">
      <div className="amber" id={rootId} data-mode={mode} data-template="manual" data-brief={brief}>
        {showChrome ? <TopBar data={data} entries={entries} embedded={embedded} /> : null}
        <div className="layout">
          {showContents ? <TableOfContents entries={entries} /> : null}
          <Chapters {...chapters} />
        </div>
        {showChrome ? (
          <AmberRuntime
            rootId={rootId}
            embedded={embedded}
            sections={entries.map((e) => e.id).join(",")}
          />
        ) : null}
      </div>
    </div>
  );
}

function FragmentKey({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
