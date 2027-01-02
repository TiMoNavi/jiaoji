import type { Metadata } from "next";
import { SAMPLE_CHANNELS, SectionPreview } from "@jiaoji/blocks";
import "@jiaoji/motion/styles.css";
import "@jiaoji/blocks/styles.css";
import "@jiaoji/blocks/amber.css";
import { profileGroups } from "./profile-groups";
import { strengthGroups } from "./strength-groups";
import { backgroundGroups } from "./background-groups";
import "./blocks.css";

export const metadata: Metadata = { title: "积木总览 · 交集（开发）" };

const GROUPS = [...profileGroups, ...strengthGroups, ...backgroundGroups];

function catalogNavigation() {
  return (
    <nav className="bc-nav" aria-label="积木目录">
      <p className="bc-nav-title">积木总览</p>
      {GROUPS.map((g) => (
        <a key={g.id} href={`#${g.id}`}>
          {g.title}
        </a>
      ))}
      <a href="/dev/profile">← 样例列表</a>
    </nav>
  );
}

export default function BlockCatalog() {
  return (
    <div className="bc-shell">
      {catalogNavigation()}
      <main className="bc-main">
        <header className="bc-intro">
          <h1>积木总览</h1>
          <p>
            每种积木、每个变体、有图 / 没图各一份，来自 Amber
            样例和“照片情况”样例（没有照片的位置是占位插画）。共 {GROUPS.length} 种积木，
            {GROUPS.reduce((n, g) => n + g.entries.length, 0)} 个版本。
          </p>
        </header>
        {GROUPS.map((g) => (
          <section key={g.id} id={g.id} className="bc-group">
            <h2>{g.title}</h2>
            <p className="bc-summary">{g.summary}</p>
            {g.entries.map((e) => (
              <figure key={e.label} className="bc-entry">
                <figcaption>
                  <b>{e.label}</b>
                  {e.note ? <span>{e.note}</span> : null}
                </figcaption>
                <div className="bc-frame">
                  <SectionPreview
                    profile={e.profile}
                    channels={e.channels ? SAMPLE_CHANNELS : []}
                  />
                </div>
              </figure>
            ))}
          </section>
        ))}
      </main>
    </div>
  );
}
