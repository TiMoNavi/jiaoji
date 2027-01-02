import type { RenderContext } from "../context";
import type { PageModel, Section } from "../model";
import { Portrait } from "../parts";
import { Glance } from "./glance";
import { SectionView } from "./shared";

function TopBar({ ctx, topLinks }: { ctx: RenderContext; topLinks: Section[] }) {
  return (
    <header className="jp-topbar">
      <span className="jp-topbar-owner">
        <Portrait
          image={ctx.owner.avatar}
          name={ctx.owner.displayName}
          ctx={ctx}
          className="jp-mini"
        />
        <span>
          <strong>{ctx.owner.displayName}</strong>
          <small>个人说明书</small>
        </span>
      </span>
      <span className="jp-topbar-right">
        {ctx.ownerView ? <span className="jp-viewbadge">本人视图</span> : null}
        {topLinks.map((s) => (
          <a key={s.node.id} href={`#${s.anchor}`}>
            {s.title}
          </a>
        ))}
      </span>
    </header>
  );
}

/**
 * manual（长页说明书）：Amber 的信息结构 + 首页的视觉。
 * 顶栏（头像 + 姓名 + 快捷链接）+ 摘要条 + 按版式顺序的栏目。目录由栏目自动生成，不由模型写；目前只作为“跳到目录”的无障碍入口（聚焦时才显示），侧栏目录还没做。
 */
export function ManualTemplate({ model, ctx }: { model: PageModel; ctx: RenderContext }) {
  const cover = model.sections.find((s) => s.node.type === "cover");
  const rest = model.sections.filter((s) => s !== cover);
  // 顶栏右侧的快捷链接（模板里是“工作经历”“联系我”）：取经历和联系两栏
  const topLinks = ["experience", "contact"]
    .map((t) => rest.find((s) => s.node.type === t))
    .filter((s): s is NonNullable<typeof s> => !!s);
  const toc = rest.filter((s) => s.node.type !== "gallery" || s.node.title);
  return (
    <div className="jp-manual">
      <TopBar ctx={ctx} topLinks={topLinks} />
      {/* 只有一两个栏目时目录没有用处，不出 */}
      {toc.length >= 3 ? (
        <nav className="jp-toc" aria-label="页面目录">
          <ul>
            {toc.map((s) => (
              <li key={s.node.id}>
                <a href={`#${s.anchor}`}>{s.title}</a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <main className="jp-main jp-paper">
        {cover ? <SectionView section={cover} model={model} ctx={ctx} /> : null}
        <Glance model={model} />
        {rest.map((s) => (
          <SectionView key={s.node.id} section={s} model={model} ctx={ctx} />
        ))}
      </main>
    </div>
  );
}
