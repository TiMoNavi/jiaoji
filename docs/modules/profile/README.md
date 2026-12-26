# 用户画像模块：采集 Skill 和个人说明书

> 2026-12-26 按 `main`（`8d909a6`）的代码整理。这个分支只有说明和效果图，没有改代码。
> 标“实测”的是这次跑过的；其余来自读代码。

**一句话**：用户交资料、和 AI 聊几轮、确认内容，得到一份像设计过的简历一样的主页，叫“个人说明书”。同一份画像有三个用处：推荐的数据、个人主页、分享出去的图片。

**给接手的人**：采集和说明书都已经做好，直接复用。活动里的“我的画像”、推荐里点头像、分享链接，用的都应该是同一个说明书组件。不要另画一套主页，也不要自己画头像。

![个人说明书，虚构人物，没有上传照片](manual.png)

上图是用正式代码渲染的虚构人物，没传照片，所以显示两张默认头像。

## 1. 从聊天到主页

```
交资料、聊天 ──► AI 写草稿 ──► 服务端核对 ──► 本人确认 ──► 本人点发布 ──► 按访客裁剪 ──► 说明书
 Skill          profile.propose   service.ts     确认卡        publish        policy        blocks
```

1. AI 按 Skill 提问，每得到一条信息就调用 `profile.propose` 写进草稿。
2. 服务端核对来源。说是“本人说的”或“资料里写的”，就要能在对话或资料原文里对上；对不上按 AI 推断处理，必须本人确认。
3. 本人在确认卡上点保留或去掉，也可以直接改。
4. 本人点发布，服务端把当时的内容存成一个版本。
5. 有人打开主页时，先按访客身份去掉他看不到的内容，再渲染。

## 2. 采集 Skill

入口是 [SKILL.md](../../../skills/jiaoji-profile-builder/SKILL.md)。Skill 只管怎么聊，能做什么由工具决定，做得对不对由服务端检查。

| 文件 | 内容 |
| --- | --- |
| [SKILL.md](../../../skills/jiaoji-profile-builder/SKILL.md) | 主流程和规则 |
| [examples/propose.md](../../../skills/jiaoji-profile-builder/examples/propose.md) | 写草稿的示例 |
| [references/blocks.md](../../../skills/jiaoji-profile-builder/references/blocks.md) | 每个栏目有哪些字段。由代码生成，不要手改 |
| [references/evidence.md](../../../skills/jiaoji-profile-builder/references/evidence.md) | 怎么处理证据和夸大 |
| [references/sensitive.md](../../../skills/jiaoji-profile-builder/references/sensitive.md) | 敏感信息 |
| [references/assessments.md](../../../skills/jiaoji-profile-builder/references/assessments.md) | 外部测评结果 |
| [references/lenses/](../../../skills/jiaoji-profile-builder/references/lenses/) | 四种活动的问题库 |

**聊天的六个阶段**：开场 `opening` → 经历 `experience` → 这次来做什么 `purpose` → 补充 `extras` → 看初稿 `review` → 发布 `publish`。前面几步由服务端按写入的内容自动推进。

**主要规则**

- 先看已有资料，资料里有的不再问。
- 选项可以自带要写入的内容，本人一点就写好，不用再说一遍。
- 一次确认 3–6 条。
- 每条写具体。没聊到的不写，团队成果不写成个人成果。
- AI 不能自己决定可见范围。
- 发布、换头像只能由本人点击。

**四种活动镜头**在 [packages/schema/src/lenses/](../../../packages/schema/src/lenses/)，决定问什么、哪些栏目必填。

| 镜头 | 用在 | 要收集的内容 |
| --- | --- | --- |
| `pro` | 论坛、职业社交 | 定位、现状、2 段经历、2 条能提供的、想找、兴趣、照片、联系方式 |
| `hackathon` | 黑客松 | 定位、现状、作品、能负责的、想找、组队情况、兴趣、联系方式 |
| `academic` | 学术会议 | 定位、现状、作品、能提供的、想找、联系方式 |
| `casual` | 休闲局 | 定位、想找、3 个兴趣、照片、联系方式 |

## 3. AI 能用的工具

| 工具 | 作用 | 实现 |
| --- | --- | --- |
| `profile.get_context` / `profile.get_draft` | 读进度、清单、已有草稿 | [services/profile/src/tools.ts](../../../services/profile/src/tools.ts) |
| `profile.propose` | 增、改、删草稿内容 | 同上 |
| `ui.ask` / `ui.confirm_facts` | 出选择题、确认卡 | 同上 |
| `ui.show_preview` / `ui.set_stage` / `ui.open_contact_settings` | 看初稿、切换阶段、打开联系方式设置 | 同上 |
| `material.list` / `read` / `fetch_link` / `describe_photo` | 读本人交的文件、链接、照片说明 | [services/material/src/tools.ts](../../../services/material/src/tools.ts) |
| `material.request_avatar` | 显示“设为头像”确认卡 | [apps/api/src/me/interview-avatar.ts](../../../apps/api/src/me/interview-avatar.ts) |

契约里还有 `profile.polish`、`profile.set_strengths`、`profile.request_review`、`ui.request_upload` 等，后端目前没有实现，不要当成能用。

## 4. 画像服务

代码在 [services/profile/src/](../../../services/profile/src/)，端口 4007，用自己的数据库表。

| 文件 | 内容 |
| --- | --- |
| [service.ts](../../../services/profile/src/service.ts) | 写草稿、确认、修改、发布、读取 |
| [model.ts](../../../services/profile/src/model.ts) | 阶段、清单、内容够不够、原文核对、联系方式识别 |
| [tools.ts](../../../services/profile/src/tools.ts) | 给 AI 的工具 |
| [index.ts](../../../services/profile/src/index.ts) | 给网页的接口 |
| [db.ts](../../../services/profile/src/db.ts) | 表：事实、修改记录、版式、发布版本、访谈进度 |

| 接口 | 作用 |
| --- | --- |
| `GET /me/profile/draft` | 读我的草稿、进度和预览 |
| `POST /me/profile/cards/:id/pick` | 点选项 |
| `POST /me/profile/facts/confirm`、`/reject` | 确认、去掉 |
| `PATCH /me/profile/facts/:id` | 本人修改 |
| `POST /me/profile/publish` | 发布 |
| `GET /profiles/:handle/page` | 按访客身份读取已发布的主页 |

**改代码时要保住的规则**

- 本人改过的内容，AI 不能改回去。
- 发布前必须有已确认的一句话定位。
- 撤回和收紧可见范围立即生效；放宽要重新发布。
- 首次发布默认打开“允许用于推荐”，页面上要写明，本人可以关。关过的不会被重新打开。
- 联系方式不写进画像，单独存放，按本人设的范围展示。

## 5. 说明书怎么画出来

```
ProfileData ──► filterProfile ──► ProfilePage ──► buildPageModel ──► toAmberData ──► AmberPage
 画像数据        去掉不能看的       选模板           整理栏目           填进说明书       17 个栏目
```

| 文件 | 内容 |
| --- | --- |
| [packages/policy/src/index.ts](../../../packages/policy/src/index.ts) | `filterProfile`：按访客身份裁剪 |
| [packages/blocks/src/profile-page.tsx](../../../packages/blocks/src/profile-page.tsx) | `ProfilePage`：总入口 |
| [packages/blocks/src/model.ts](../../../packages/blocks/src/model.ts) | 把事实整理成栏目 |
| [packages/blocks/src/amber/adapter.ts](../../../packages/blocks/src/amber/adapter.ts) | 栏目数据转成说明书需要的样子，含标题和默认选项 |
| [packages/blocks/src/amber/types.ts](../../../packages/blocks/src/amber/types.ts) | `DEFAULT_ORDER`：17 个栏目的顺序 |
| [packages/blocks/src/amber/sections.tsx](../../../packages/blocks/src/amber/sections.tsx) | 每个栏目的画法 |
| [packages/blocks/src/amber/extra.css](../../../packages/blocks/src/amber/extra.css) | 手写样式，改样式改这里 |
| [packages/blocks/src/amber/amber.css](../../../packages/blocks/src/amber/amber.css) | 生成的样式，不要手改 |

AI 只填内容，不写网页代码。没有内容的栏目整块不显示。

**网页里统一用** [profile-paper.tsx](../../../apps/web/src/modules/profile/profile-paper.tsx) 的 `ProfilePaper` 和 `PublishedPaper`，现在有五处：

| 位置 | 文件 |
| --- | --- |
| 做画像时右侧的预览 | [panel.tsx](../../../apps/web/src/modules/profile/panel.tsx) |
| 分享链接打开的主页 | [public-profile.tsx](../../../apps/web/components/flow/public-profile.tsx) |
| 我的页面 | [me-page.tsx](../../../apps/web/components/flow/me-page.tsx) |
| 推荐里点开某个人 | [people-cards.tsx](../../../apps/web/src/modules/people/people-cards.tsx) |
| 弹出的画像 | [profile-overlay.tsx](../../../apps/web/components/flow/profile-overlay.tsx) |

[profile-view.tsx](../../../apps/web/components/flow/profile-view.tsx) 是旧版主页，用字母当头像，已经没有页面引用，不要接回来。

## 6. 默认头像

图片没有丢，都在 [apps/web/public/avatars/](../../../apps/web/public/avatars/)。

| 文件 | 用在 |
| --- | --- |
| `default-rect.png` | 说明书“关于我”，本人没设头像时 |
| `contact-hi.png` | 说明书“联系我”，挥手的那张 |
| `default-circle.png` | 单屏卡片、推荐里的人物卡 |
| `default-square.png` | 方形头像位 |

代码在 [avatar-art.tsx](../../../packages/blocks/src/avatar-art.tsx)：`DefaultAvatar` 和 `DEFAULT_AVATAR_URLS`。图片加载失败时才显示像素小人。

**还没用上默认头像的地方**

| 位置 | 现在的样子 | 应该改成 |
| --- | --- | --- |
| [save-card.ts](../../../apps/web/components/flow/save-card.ts) 保存的分享图 | 紫色圆圈加名字最后一个字；底部固定写“交集 · 周末黑客松” | 本人头像或默认头像；写真实活动名，没有活动就不写 |
| [match-card.tsx](../../../apps/web/components/flow/match-card.tsx) 发布成功页的卡片 | 没头像时显示名字最后一个字 | `default-circle.png` |
| 停点 1 的线框图 | 另画的灰色线条人 | 换成现有说明书和默认头像 |

## 7. 已知缺口

按对用户的影响排序。

1. **上传的照片只能当头像，进不了说明书。** 说明书的照片墙、作品图、经历配图已经会画，但图片地址是 `/media/<编号>`，后端和网关都没有提供这个地址。要补：读取图片的接口（按访客身份判断能不能看）、写入时检查照片是本人的、让本人选照片放在哪一栏。
2. **分享页的字太小。** 分享页把说明书固定缩到 380 像素宽。实测缩到 0.44 倍，正文原本 16 像素，只剩约 7 像素，在电脑上也一样，见下图。需要给手机做单独排版，电脑上放开宽度。`paper.css` 里写着“窄屏只整体缩放”，改之前先更新这条约定。
3. **分享图不是说明书。** 现在保存的是 1280×720 的简单卡片，没有说明书的设计。
4. **分享链接没有预览信息。** 主页在浏览器里才加载内容，没有设置标题、简介和预览图，发到聊天软件里不会显示卡片。
5. **没填年龄的人，场外访客打不开主页。** 实测 `canSee` 对年龄未知的人按未成年处理，公开内容也不给场外访客看，页面显示“没有这个主页”。怎么确认成年，等产品方决定。
6. **入口顺序。** 新定位是登录后先进活动，画像是活动里的一个板块；没有已发布的画像，推荐打不开，并引导去做画像。见停点 1 修订稿的 D70。
7. **便当格、学术主页等模板还没做。** 镜头里写了 `bento`、`academic`，实际会显示成说明书。能用的只有 `manual` 和 `card`。
8. **样式不能重新生成。** [build-amber-assets.py](../../../packages/blocks/scripts/build-amber-assets.py) 需要的原稿没有进仓库。现有 `amber.css` 能正常使用，改样式写在 `extra.css`。

![分享页现在的样子：整页缩小，字很小](share-page.png)

上图按分享页的缩放规则渲染，不是从线上截的。

## 8. 预览和测试

- **预览**：启动网页后打开 `/dev/profile`，可以看各种样例；`/dev/profile/blocks` 看单个栏目。这些 `/dev` 页面在正式环境没有关闭，上线前要挡住。
- **采集效果评测**：见 [tools/eval-profile/README.md](../../../tools/eval-profile/README.md) 和 [benchmarks/](../../../benchmarks/README.md)。

| 测试 | 2026-12-26 的结果 |
| --- | --- |
| `packages/blocks/test`（渲染） | 69 条通过 |
| `packages/policy/test`（谁能看到什么） | 345 条通过 |
| `apps/api/test/profile.test.ts`（采集、确认、发布） | 21 条通过 |
| `apps/api/test/profile-service.test.ts`（服务拆分后） | 2 条通过 |

以上在临时环境里单独跑。没有跑整套 `pnpm check`，没有连真实 AI 聊过，也没有在真手机上看过。

## 9. 相关文档

- [02 · Skill 与流程](../../design/02-skill-and-flow.md)
- [06 · 栏目与模板](../../design/06-blocks-and-templates.md)
- [07 · 分享与联系方式](../../design/07-sharing-and-contacts.md)
- [12 · 画像变成页面](../../design/12-profile-to-page.md)：2026-12-11 的规划，里面“还没有渲染”的说法已经过时
- 推荐模块的说明在分支 `claude/match-module` 的 `docs/modules/match/README.md`
