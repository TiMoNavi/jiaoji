import type { ReactNode } from "react";
import { AmberRuntime } from "./runtime";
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
  /** page：整页（顶栏、左侧目录固定在窗口里，给公开主页用）；embedded：放进别的页面里的一块（没有固定元素） */
  mode?: "page" | "embedded";
  /** 整页模式下带不带顶栏和目录栏。积木总览里只想看单个模块时关掉 */
  chrome?: boolean;
  order?: readonly AmberModule[];
  /** 词块少于这个数时退成标签行 */
  cloudMin?: number;
  /** 同一个文档里放多份页面时给每份一个不同的 id */
  rootId?: string;
}

/** 这个数据里有没有某个栏目（首页的快捷入口只指向存在的栏目） */
function presence(data: AmberData): (id: string) => boolean {
  const ids = new Set<string>();
  if (data.about) ids.add("about");
  if (data.social) ids.add("social");
  if (data.experience) ids.add("experience");
  if (data.education) ids.add("education");
  if (data.cases) ids.add("cases");
  if (data.featuredProject) ids.add("featured-project");
  if (data.products) ids.add("products");
  if (data.collaboration) ids.add("collaboration");
  if (data.contact) ids.add("contact");
  if (data.life) ids.add("life");
  for (const c of data.clouds ?? []) ids.add(c.id);
  for (const l of data.lists ?? []) ids.add(l.id);
  return (id) => ids.has(id);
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

function sectionRenderers(data: AmberData, cloudMin: number): Record<AmberModule, () => ReactNode> {
  const has = presence(data);
  return {
    opening: () => <Opening data={data} has={has} />,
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

function TopBar({ data }: { data: AmberData }) {
  return (
    <>
      <a className="skip-link" href="#main-content">
        跳到正文
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="signature" href="#cover">
            <span>
              <strong title={data.name}>{data.name || "个人说明书"}</strong>
              <small>个人说明书</small>
            </span>
          </a>
          <nav className="topbar-links" aria-label="顶部导航">
            {data.experience ? <a href="#experience">工作经历</a> : null}
            {data.contact ? <a href="#contact">联系我</a> : null}
          </nav>
        </div>
      </header>
    </>
  );
}

function TableOfContents({ entries }: { entries: TocEntry[] }) {
  return (
    <aside className="rail" id="sidebar">
      <nav aria-label="章节目录" id="contents">
        {entries.map((e) => (
          <a key={e.id} href={`#${e.id}`} className={e.sub ? "rail-subsection" : undefined}>
            {e.label}
          </a>
        ))}
      </nav>
    </aside>
  );
}

export function AmberPage({
  data,
  mode = "page",
  chrome = true,
  order = DEFAULT_ORDER,
  cloudMin = 3,
  rootId = "amber-root",
}: AmberPageProps) {
  const render = sectionRenderers(data, cloudMin);
  const entries = toc(data, order);
  const showChrome = chrome && data.cover !== undefined;
  return (
    <div className="amber-fit">
      <div className="amber" id={rootId} data-mode={mode} data-template="manual">
        {showChrome ? <TopBar data={data} /> : null}
        <div className="layout">
          {showChrome ? <TableOfContents entries={entries} /> : null}
          <div className="amber-main" id="main-content" role="main" tabIndex={-1}>
            <Cover data={data} />
            {order.map((m) => (
              <FragmentKey key={m}>{render[m]()}</FragmentKey>
            ))}
          </div>
        </div>
        {showChrome && mode === "page" ? <AmberRuntime rootId={rootId} /> : null}
      </div>
    </div>
  );
}

function FragmentKey({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
