# 11 · 活动创建（框架与接口）

> 本阶段只定框架和接口。画像模块需要从这里读取“活动档案”，所以接口必须先定下来。

## 1. 流程

```
主办方：“想在杭州办一个 200 人的 AI 硬件黑客松”
  → 策划对话（Skill：jiaoji-event-planner）
      只追问会改变方案的问题：类型、人数、时长、目标人群、产出形式；其余给默认值
  → 画布：活动策划案（可读文档）+ 活动档案（结构化）
  → 画布：活动主页（主视觉、议程、参与方式），带图片生成
  → 发布：邀请码、活动二维码、海报；挂上微信群二维码
  → 运营：查看成员、审批、切换时段、更换群码
```

活动策划也是“对话 + 画布 + Skill + MCP”的形态，与画像共用同一个工作台壳（见 [05](05-frontend.md) 第 2 节）。

## 2. 活动档案（Event Profile）

这是整个系统的关键对象：画像模块从它读取镜头，推荐模块从它读取时段和匹配目标。

```jsonc
{
  "kind": "hackathon",                 // hackathon | academic | casual | forum | custom
  "audience": "高校学生和独立开发者，约 200 人",
  "size": 200,
  "phases": [                          // 推荐的目标随时段变化
    { "id": "pre",   "label": "赛前",   "goal": "组队",          "until": "2027-01-10T09:00+08:00" },
    { "id": "build", "label": "开发中", "goal": "求助 / 技术交流" },
    { "id": "demo",  "label": "路演",   "goal": "看项目 / 找合作" },
    { "id": "after", "label": "赛后",   "goal": "长期合作" }
  ],
  "lens": { "…": "画像镜头配置，结构见 02 第 3 节" },
  "match_goals": ["组队互补", "技术求助", "评委与导师"],
  "facets": ["stack", "team"],         // 本场额外采集的字段，对应积木
  "contact_defaults": { "wechat": "connected" },  // 只是建议值，不能覆盖用户的选择（见 07）
  "version": 3
}
```

### 2.1 内置模板

| 类型 | 典型时段 | 匹配目标 | 默认画像模板 | 额外字段 |
| --- | --- | --- | --- | --- |
| 黑客松 | 报名、组队、开发、路演、赛后 | 角色互补、技术求助 | `bento` | 技术栈、组队状态、点子 |
| 学术会议 | 会前、分会场、茶歇、晚宴 | 同方向交流、方法互补、找合作者 | `academic` | 研究方向、代表论文、职业阶段 |
| 休闲局 | 签到、破冰、分组、自由交流 | 共同兴趣、聊得来 | `card` | 兴趣、社交能量 |
| 论坛 / 行业会 | 主题演讲、圆桌、展区 | 业务合作、招聘、投资 | `manual` | 公司与角色、提供和寻找的资源 |

## 3. MCP 工具（`event.*`）

| 工具 | 作用 |
| --- | --- |
| `event.get_draft` / `event.propose` | 读取和修改策划案与活动档案（经 schema 校验） |
| `event.apply_template(kind)` | 套用内置模板作为起点 |
| `event.generate_cover(prompt, style)` | 生成主视觉（图像模型），结果进入画布等待确认 |
| `event.propose_page(ops)` | 修改活动主页的积木 |
| `ui.*` | 与画像共用：选项、上传、确认卡片 |

**发布、发放邀请码、修改成员**这三类操作没有 AI 工具，只能由主办方在界面上完成。

## 4. 邀请码与微信群

- **邀请码**：6–8 位，去掉易混淆字符；可以设置有效期和次数上限；随时作废重新生成。入场方式可选：凭码直接加入，或者需要主办方审批。
- **活动二维码**：指向 `/e/{code}`，用于海报和现场。
- **微信群**：主办方上传群二维码，系统记录过期时间（7 天），到期前 1 天提醒更换；过期后自动隐藏，换上新码前显示“群码更新中”。

## 5. 对其他模块的接口

| 读者 | 接口 |
| --- | --- |
| 画像模块 | `EventRead.context(event_id)`：名称、描述、镜头配置；成员关系校验 |
| 推荐模块 | `EventRead.phases(event_id)`、`match_goals`；事件：`event.phase.changed`、`event.member.changed` |
| 前端 | `event-canvas` 插件（策划案、主页编辑、成员管理） |

## 6. 数据（独立 schema，P4 时细化）

```
events          (id, title, kind, status, invite_code, join_policy, starts_at, ends_at, created_by)
event_profiles  (event_id, version, profile jsonb, created_at)          -- 活动档案，按版本保存
event_pages     (event_id, version, tree jsonb)                          -- 主页积木树
event_members   (event_id, user_id, role, state, joined_at)              -- organizer | member；active | pending | left | removed
event_groups    (event_id, qr_media_id, expires_at, created_at)          -- 微信群码
event_phases_log(event_id, phase_id, started_at)                         -- 时段切换记录（供推荐触发）
```
