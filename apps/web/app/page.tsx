import { tokens } from "@jiaoji/ui";

/** 占位首页。引导流程、工作台、公开主页由 14、20、23 实现。 */
export default function Home() {
  return (
    <main
      style={{ padding: "48px 16px", maxWidth: 720, margin: "0 auto", color: tokens.foreground }}
    >
      <h1>交集</h1>
      <p>地基已就绪。页面由后续任务实现。</p>
    </main>
  );
}
