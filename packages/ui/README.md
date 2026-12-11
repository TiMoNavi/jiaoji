# 交集设计系统

Web 根布局从 `@jiaoji/ui/theme.css` 加载 Tailwind v4 主题、语言字体栈和基础样式。普通 CSS 可以直接引入 `@jiaoji/ui/tokens.css`。拉丁字体来自首页参考中留存的 Inter 与 Bricolage Grotesque，自带 OFL 授权文本。中文由设备字体渲染。

基础组件从 `@jiaoji/ui` 导入。公开页可从 `@jiaoji/ui/card` 按需导入静态卡片，动效按需导入 `@jiaoji/motion/gradient-text`。交互区域使用 `MotionPreferenceProvider` 共享暂停状态；页面布局引入 `@jiaoji/motion/styles.css` 提供动效附属样式。

`IllustratedAvatar` 提供六款原创 CSS 扁平头像。通过 `portrait` 选择样式；提供 `label` 时读屏器会读出头像名称。

从 `/dev/ui` 查看组件与动效。系统的减少动态效果优先，页面开关可以随时停止动画。
