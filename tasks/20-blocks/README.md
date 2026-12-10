# 20 · 积木与模板（漂亮、可以分享的画像主页）

> 阶段 C · 依赖：00、13 · 解锁：23、24（分享卡）、32（活动主页复用积木机制）

## 目标

把 profileData 渲染成**漂亮、按访问者裁剪、手机优先**的个人主页：信息结构参考 Amber 模板，视觉和动效来自设计系统。同时提供画布中可以直接编辑的积木编辑器。

## 必读

- [06 积木与模板](../../docs/design/06-blocks-and-templates.md)（全文）
- [05 第 6、7 节](../../docs/design/05-frontend.md)
- [07 第 1 节：五种访问者身份](../../docs/design/07-sharing-and-contacts.md)
- [references/profile-template/](../../references/profile-template/README.md)：先打开 `standalone.html` 看一遍，再看 `module-map.png`

## 范围

1. **积木注册表**：每种积木由 schema（来自 `packages/schema`）、渲染、编辑（Puck 字段配置）、`guide.md` 和 `sample.json` 组成。
2. **P1 积木（06 第 3 节中标 ★ 的）**：cover、about、experience、projects、featured、offers、seeking、collaboration、interests（含外链）、gallery、links、contact（只渲染占位，渠道由 24 提供）、text。
3. **模板**：先做 `manual`（Amber 的结构 + 首页的视觉）和 `card`（单屏名片）。`bento`、`academic`、`doc` 放到后面。
4. **渲染管线**：profileData + 访问者身份 → 过滤事实 → 隐藏空积木 → SSR。公开页路由为 `/p/{handle}` 和 `/e/{event}/p/{handle}`。
5. **Puck 编辑器集成**：画布中拖拽排序、属性面板，编辑结果对应到 `profile.propose` 的操作格式。
6. **生成 Skill 文档**：从各积木的 `guide.md` 汇总生成 `blocks.md`，交给 22 使用。
7. **视觉回归**：Amber 样例在 manual 和 card 两种模板下的桌面和手机截图，作为基线。

## 不做

画像的存储和权限判定（21）；联系方式的真实数据（24）；分享卡图片（24）。

## 负责的目录

`packages/blocks/`、`apps/web/app/p/`、`apps/web/app/e/[event]/p/`。

## 验收

- Amber 样例在 manual 模板下，信息完整度不低于原版；视觉符合首页风格。
- 一个只有 3 条事实的“很少信息”样例，在 card 模板下也好看，不出现空模块。
- 同一份数据以访客、本场成员、本人三种身份渲染，可见内容符合预期（有快照测试）。
- 公开页首屏 JS 在预算内；开启“减少动态效果”后正常显示。
