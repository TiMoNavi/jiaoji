# 首页参考（同频 Team Matcher）

**用途：美术与动效的参考。** 人物、活动和文案都是演示数据，不是业务规则。

| 位置 | 内容 |
| --- | --- |
| `app/globals.css`、`presentation.css`、`refinements.css`、`navigation.css` | 设计令牌（`--primary #5b3df5`、`--lime #d9f85f`、圆角……）和页面样式 |
| `app/fonts/` | Bricolage Grotesque、Inter（拉丁字符子集） |
| `components/effects/` | 动效组件：kinetic-heading、text-reveal、gradient-text、blur-crossfade、material-surface、tilt-card、kit-marquee、hero-beams、profile-orbit、model-wheel、role-wheel、animated-selection、grid-background、gradient-floor |
| `components/illustrations/frost-cloud.tsx`、`components/ai-companion.tsx` | AI 形象：磨砂小云朵 |
| `components/motion-preference.tsx`、`motion-primitives.tsx` | 减少动态效果和全局暂停 |
| `components/sections/` | 首页六幕：hero、people、profile、recommendations、community、footer |
| `components/ui/` | shadcn 基础组件（radix-vega 风格） |
| `integration/` | 登录面板、活动入口面板等接入示例 |
| `docs/V2…V6*.md` | 每一轮视觉和动效的决策记录（**先读这些**） |
| `docs/中文文案.md` | 文案语气参考 |
| `docs/screenshots/v6*/` | 最新版截图：1440、390 等宽度 |

**依赖**（源码中实际用到的）：next、react、motion、radix-ui、class-variance-authority、lucide-react，以及 Tailwind v4（`@tailwindcss/turbopack`）。原目录没有 `package.json`，版本以新项目的锁文件为准。

**新方案如何使用它**：见 [05 · 第 7 节](../../docs/design/05-frontend.md)。
