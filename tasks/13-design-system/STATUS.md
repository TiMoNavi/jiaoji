# 13 · 设计系统（令牌、组件、动效、AI 形象） · 进度

> 由负责本任务的会话维护。每次停下前更新。任务书见 [README.md](README.md)。

## 状态

已完成，待集成（2026-12-11）。

## 已完成

- `@jiaoji/ui` 提供浅色主题、Tailwind v4 映射、Inter 与 Bricolage Grotesque、Radix Vega 基础组件和六款原创插画头像。
- `@jiaoji/motion` 提供任务书要求的 14 种动效、全局暂停和系统减少动态效果。磨砂云朵支持空闲、思考、读取材料和完成状态。
- `/dev/ui` 展示基础组件、动效和状态交互。Chrome 对照首页参考 V6 截图检查 1440 与 390 宽度，另在 320 宽度验证无横向溢出。浏览器字体接口确认标题与正文拉丁字形分别使用 Bricolage Grotesque 与 Inter，中文使用 Microsoft YaHei。
- 浏览器验证对话框焦点约束与关闭后复位、资料选择、助手状态切换和动画暂停。生产构建的代表性公开页使用 Card 和 GradientText 子路径导入，首屏 JS 为 139,256 字节（gzip），预算为 150 KB。

## 进行中

（无）

## 阻塞与待决

（无）

## 对其他任务的请求

（无）

## 交接说明

参见[设计系统用法](../../packages/ui/README.md)。Web 根布局已加载 Tailwind v4 与字体，新增工作台或画像页可直接使用主题。需要展示动效的区域额外引入 `@jiaoji/motion/styles.css`，通过 `MotionPreferenceProvider` 共享暂停状态。公开页按需导入卡片和轻量动效，并验收自己的首屏预算。
