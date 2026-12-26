import type { Metadata } from "next";
import Link from "next/link";
import { MEDIA_SAMPLES } from "@jiaoji/blocks";
import { SAMPLES, TEMPLATES, VIEWS, VIEW_LABEL } from "./samples";

export const metadata: Metadata = { title: "画像页面预览 · 交集（开发）" };

export default function ProfileDevIndex() {
  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "48px 20px", lineHeight: 1.8 }}>
      <h1>画像页面预览（开发用）</h1>
      <p>样例 × 访问者视角 × 模板。数据来自 mocks 和 packages/blocks 的样例，不依赖后端。</p>
      {Object.entries(SAMPLES).map(([key, s]) => (
        <section key={key} style={{ marginTop: 24 }}>
          <h2 style={{ fontSize: 18 }}>{s.label}</h2>
          {TEMPLATES.map((t) => (
            <p key={t} style={{ margin: 0 }}>
              {t}：
              {VIEWS.map((v) => (
                <Link key={v} href={`/dev/profile/${key}/${v}/${t}`} style={{ marginRight: 12 }}>
                  {VIEW_LABEL[v]}
                </Link>
              ))}
            </p>
          ))}
        </section>
      ))}
      <section style={{ marginTop: 32 }}>
        <h2 style={{ fontSize: 18 }}>照片情况样例（同一个积木，照片多 / 少 / 无、不同张数）</h2>
        {Object.entries(MEDIA_SAMPLES).map(([key, s]) => (
          <p key={key} style={{ margin: 0 }}>
            <Link href={`/dev/profile/media/${key}`}>{s.label}</Link>
          </p>
        ))}
      </section>
    </main>
  );
}
