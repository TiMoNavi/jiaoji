# 13 · 设计系统（令牌、组件、动效、AI 形象）

> 阶段 B · 依赖：00 · 解锁：14、20、23、25、32、43（所有前端）

## 目标

把首页参考的美术和动效提炼成所有页面共用的包。之后的前端任务都只从这里取样式，不再各自调色、各写动画。

## 必读

- [05 第 7 节：视觉与动效](../../docs/design/05-frontend.md)
- [references/homepage/README.md](../../references/homepage/README.md)，以及其中 `docs/V2…V6*.md` 的全部设计记录
- 首页参考的截图：`references/homepage/docs/screenshots/v6*/`

## 范围

1. **`packages/ui`**：
   - 设计令牌：颜色、字号层级、圆角、阴影、间距，以 CSS 变量和 Tailwind v4 主题的形式提供；
   - 字体加载：Bricolage Grotesque、Inter；中文字体栈单独验证字形；
   - 基础组件：按钮、输入、对话框、标签、头像、卡片等（shadcn / radix-ui，沿用参考的 `radix-vega` 风格）。
2. **`packages/motion`**：从参考中提炼动效组件，**每个文件都注明来源**：
   - kinetic-heading、text-reveal、gradient-text、blur-crossfade；
   - material-surface、tilt-card、kit-marquee、hero-beams；
   - profile-orbit、model-wheel、role-wheel、animated-selection；
   - grid-background、gradient-floor；
   - motion-preference：支持“减少动态效果”和全局暂停。
3. **AI 形象**：frost-cloud / ai-companion，提供几种状态（空闲、思考、读取材料、完成），供 14 和 23 使用。
4. **组件展示页**：`apps/web` 下的 `/dev/ui`，每个组件和动效都能单独查看，并能切换“减少动态效果”。
5. **插画头像集**：用于演示数据和空状态（来源要合规）。

## 不做

业务页面。

## 负责的目录

`packages/ui/`、`packages/motion/`、`apps/web/app/dev/ui/`。

## 验收

- 在展示页上并排对比，与首页参考截图在 1440 和 390 两种宽度下观感一致。
- 字体确实加载成功，用浏览器实际检查，而不是只看 `font-family` 字符串。
- 开启“减少动态效果”后，所有动效都直接显示最终状态。
- 单个公开页面引入 `packages/ui` 和 `packages/motion` 后，首屏 JS 仍在 05 第 6 节规定的预算内。
