# 08 · 数据库与权限分层

## 1. 权限模型：两条独立的轴

| 轴 | 回答的问题 | 取值 |
| --- | --- | --- |
| **受众**（audience）：人能看到 | 谁能在页面上看到这条内容？ | `public` ⊂ `members` ⊂ `event` ⊂ `connected` ⊂ `owner` |
| **AI 用途**（ai_use）：AI 能用 | 哪些 AI 环节可以读取它？ | `build`：本人的画像助手可以读<br>`match_rank`：推荐可以用来判断“谁该见谁”，**但不会在理由中展示**<br>`match_cite`：推荐理由可以引用（仍要满足受众条件） |

两条轴必须分开，因为确实存在这样的需求：

- **能看到，但不用于推荐**：兴趣照片公开展示，但用户不希望被按照片推荐；
- **不展示，但可用于推荐**：本场想找“联合创始人”，不想写在公开页面上，但希望推荐能用上；
- **都不行**：原始简历、手机号。

### 1.1 规则

1. **用户关闭“允许用于推荐”后**，所有 `match_*` 用途立即失效。
2. **推荐理由**只能引用对读者可见、并且带有 `match_cite` 的事实。
3. **只凭 `match_rank` 隐藏信号促成的匹配**，不能直接展示给任何一方，以免对方从推荐结果反推出隐藏内容。只能走**双盲互选**：分别问双方“有一位同场的人和你在找同样的东西，要不要互相介绍？”，两边都同意后才揭晓（见 [09](09-recommendation.md)）。
4. **联系方式**的表结构里没有 `ai_use` 列，从结构上保证 AI 读不到。
5. **带活动范围的事实**（`event_id` 非空），只在该活动的上下文中可见、可用。

### 1.2 默认值

| 数据 | 默认受众 | 默认 AI 用途 |
| --- | --- | --- |
| 已确认的画像事实（定位、经历、能给、兴趣…） | `public` | `build`, `match_rank`, `match_cite` |
| 本场想找 | `event` | `build`, `match_rank`, `match_cite` |
| 用户标为“不公开”的事实 | `owner` | `build`, `match_rank` |
| 原始材料（文件、链接快照、对话原文） | `owner` | `build` |
| 照片 | `public`（用户放进主页的）/ `owner`（其余） | `build` |
| 测评：卡片排序、Top 5 | `public` | `build`, `match_cite` |
| 测评：大五分数、原始作答 | `owner` | `build` |
| 联系方式 | 见 [07](07-sharing-and-contacts.md) | 无（不可设置） |
| 敏感信息（健康、信仰等，仅在用户主动要求时写入） | `owner` | `build` |

画布中每条事实都有一个小锁图标，点开可以分别设置“谁能看到”和“能否用于推荐”。

## 2. 表结构（PostgreSQL）

### 2.1 身份与同意

```sql
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handle        citext UNIQUE,                 -- 主页地址
  display_name  text NOT NULL,
  age_band      text CHECK (age_band IN ('under14','14to17','adult','unknown')) DEFAULT 'unknown',
  status        text NOT NULL DEFAULT 'active', -- active | suspended | deleting
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE identities (                       -- 一个人多种登录方式
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id),
  provider   text NOT NULL,                     -- wechat_mp | wechat_open | phone | email | github
  subject    text NOT NULL,                     -- openid / 手机号哈希 / 邮箱哈希 / GitHub id
  union_id   text,                              -- 微信 unionid，用于合并账号
  verified_at timestamptz,
  UNIQUE (provider, subject)
);

CREATE TABLE consents (
  user_id        uuid NOT NULL REFERENCES users(id),
  purpose        text NOT NULL,                 -- terms | privacy | match | guardian
  policy_version text NOT NULL,
  granted_at     timestamptz NOT NULL,
  revoked_at     timestamptz,
  PRIMARY KEY (user_id, purpose, policy_version)
);
```

### 2.2 画像：事实 + 版式 + 发布

```sql
CREATE TYPE audience AS ENUM ('public','members','event','connected','owner');

CREATE TABLE facts (
  id            text PRIMARY KEY,               -- 短 ID，例如 f_7Kx2，在推荐理由和画布中引用
  user_id       uuid NOT NULL REFERENCES users(id),
  role          text NOT NULL,                  -- identity | now | offer | seek | evidence | interest | style | link
  block_type    text NOT NULL,                  -- 归属的积木类型（experience、interests…）
  text          text NOT NULL,                  -- 可读文本（单条 ≤ 500 字）
  data          jsonb NOT NULL DEFAULT '{}',    -- 积木 schema 中的结构化字段
  audience      audience NOT NULL DEFAULT 'public',
  ai_use        text[] NOT NULL DEFAULT '{build,match_rank,match_cite}',
  event_id      uuid,                           -- 非空 = 只属于这场活动（例如本场想找）
  source_kind   text NOT NULL,                  -- interview | file | link | photo | assessment | user_edit
  source_ref    jsonb,                          -- {material_id, page} / {message_id} / {url}
  status        text NOT NULL DEFAULT 'draft',  -- draft | confirmed | withdrawn
  rev           int  NOT NULL DEFAULT 1,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX facts_owner ON facts(user_id, status);
CREATE INDEX facts_event ON facts(event_id) WHERE event_id IS NOT NULL;

CREATE TABLE fact_revisions (                   -- 每次修改都留痕：谁改的、改成什么
  fact_id   text REFERENCES facts(id),
  rev       int,
  text      text, data jsonb, audience audience, ai_use text[],
  actor     text NOT NULL,                      -- user | ai:<run_id>
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fact_id, rev)
);

CREATE TABLE layouts (                          -- 版式：积木树（Puck JSON），只引用事实 ID
  user_id   uuid NOT NULL REFERENCES users(id),
  scope     text NOT NULL,                      -- 'global' | 'event:<id>'（活动覆盖层）
  rev       int  NOT NULL,
  template  text NOT NULL,                      -- manual | card | bento | academic …
  theme     jsonb NOT NULL,
  tree      jsonb NOT NULL,                     -- [{type, variant, title, fact_ids[], props}]
  actor     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope, rev)
);

CREATE TABLE publications (                     -- 发布 = 冻结一组事实修订号 + 一个版式修订号
  user_id     uuid NOT NULL REFERENCES users(id),
  scope       text NOT NULL,
  pub_no      int  NOT NULL,
  layout_rev  int  NOT NULL,
  fact_revs   jsonb NOT NULL,                   -- {"f_7Kx2": 3, ...}
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope, pub_no)
);
CREATE TABLE profile_heads (                    -- 当前草稿和已发布版本的指针
  user_id uuid, scope text,
  draft_layout_rev int, published_pub_no int,
  PRIMARY KEY (user_id, scope)
);
```

**发布时冻结事实的修订号**：之后在草稿里修改，不会影响已发布的页面，直到再次发布。
**例外**：撤回事实（`withdrawn`）和收紧受众会**立即生效**，即使已经发布。隐私收紧不等待重新发布。

### 2.3 材料

```sql
CREATE TABLE materials (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id),
  kind        text NOT NULL,                    -- file | link | photo
  status      text NOT NULL,                    -- uploaded | scanning | parsing | ready | failed | withdrawn
  title       text,
  mime        text, size_bytes bigint, sha256 bytea,
  storage_key text,                             -- 私有桶中的对象键
  url         text, platform text,              -- 链接类
  verification text,                            -- submitted | oauth_verified | backlink_verified
  audience    audience NOT NULL DEFAULT 'owner',
  ai_use      text[] NOT NULL DEFAULT '{build}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz
);

CREATE TABLE material_chunks (                  -- 解析后的正文（已遮蔽联系方式），按页或段
  material_id uuid REFERENCES materials(id) ON DELETE CASCADE,
  seq int, locator jsonb, text text,
  PRIMARY KEY (material_id, seq)
);

CREATE TABLE material_redactions (              -- 遮蔽掉的联系方式，等待用户决定是否保存
  material_id uuid REFERENCES materials(id) ON DELETE CASCADE,
  placeholder text, kind text, value_ciphertext bytea
);

CREATE TABLE link_snapshots (                   -- 抓取缓存（按规范化 URL，多人共享）
  url_norm   text PRIMARY KEY,
  fetched_at timestamptz, http_status int, content_hash bytea,
  og jsonb, markdown_key text, expires_at timestamptz
);

CREATE TABLE media (
  id uuid PRIMARY KEY, material_id uuid REFERENCES materials(id),
  variants jsonb,                               -- 各尺寸的对象键
  width int, height int, caption text, alt text,
  face_count int, moderation text               -- pending | pass | reject
);
```

### 2.4 联系方式

```sql
CREATE TYPE contact_audience AS ENUM ('public','event','connected','owner');

CREATE TABLE contact_channels (                 -- 注意：没有 ai_use 列
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id),
  kind        text NOT NULL,                    -- wechat_id | wechat_qr | phone | email | feishu | group_qr …
  label       text,
  value_ciphertext bytea,                       -- 信封加密
  media_id    uuid,
  audience    contact_audience NOT NULL,
  expires_at  timestamptz                       -- 群二维码等
);

CREATE TABLE contact_grants (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL, target_id uuid NOT NULL,
  event_id     uuid,
  message      text,
  via          text NOT NULL,                   -- request | qr_mutual
  status       text NOT NULL,                   -- pending | accepted | ignored | revoked
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz, revoked_at timestamptz
);
CREATE UNIQUE INDEX one_active_grant ON contact_grants
  (LEAST(requester_id, target_id), GREATEST(requester_id, target_id))
  WHERE status IN ('pending','accepted');

CREATE TABLE contact_access_log (
  viewer_id uuid, owner_id uuid, channel_id uuid, context text, at timestamptz DEFAULT now()
);
```

### 2.5 测评

```sql
CREATE TABLE assessment_instruments (id text, version text, spec jsonb, license jsonb, PRIMARY KEY (id, version));
CREATE TABLE assessment_results (
  id uuid PRIMARY KEY, user_id uuid NOT NULL, instrument_id text, instrument_version text,
  source text,                                  -- in_app | self_report | screenshot | friends
  answers_ciphertext bytea, scores jsonb,
  audience audience NOT NULL DEFAULT 'owner', ai_use text[] NOT NULL DEFAULT '{build}',
  completed_at timestamptz
);
```

### 2.6 对话与 AI 审计

```sql
CREATE TABLE conversations (
  id uuid PRIMARY KEY, user_id uuid NOT NULL,
  module text NOT NULL,                         -- profile | event | people
  event_id uuid, title text,
  state jsonb,                                  -- 流程状态：阶段、清单、待确认
  librechat_conversation_id text,
  created_at timestamptz, updated_at timestamptz, deleted_at timestamptz
);
CREATE TABLE messages (
  id uuid PRIMARY KEY, conversation_id uuid REFERENCES conversations(id),
  seq int, role text, content text,             -- 已遮蔽联系方式的文本
  attachments uuid[], tool_summary jsonb, created_at timestamptz
);
CREATE TABLE agent_runs (
  run_id uuid PRIMARY KEY, conversation_id uuid, model text,
  tokens_in int, tokens_out int, cost_micros bigint, status text,
  started_at timestamptz, finished_at timestamptz
);
CREATE TABLE tool_calls (                        -- 模型读了什么、写了什么
  run_id uuid, seq int, tool text,
  facts_read text[], facts_written text[], materials_read uuid[],
  ok boolean, created_at timestamptz,
  PRIMARY KEY (run_id, seq)
);
```

### 2.7 模块间通信

```sql
CREATE TABLE outbox (                           -- 与业务写入同一事务；由投递器发到消息总线
  id bigserial PRIMARY KEY, topic text, key text, payload jsonb,
  created_at timestamptz DEFAULT now(), delivered_at timestamptz
);
-- 主题：profile.fact.changed · profile.published · profile.withdrawn · consent.changed
--       contact.granted · event.member.changed
```

## 3. 权限的执行方式

- **唯一入口**：API 服务的 `policy` 模块提供 `CanSee(viewer, ctx, fact)` 和 `UsableFor(purpose, fact)`。页面渲染、MCP 工具和对其他模块的读接口都必须经过它。
- **对其他模块的读接口**：`ProfileRead.Facts(owner, purpose, viewer?, event?)`，返回已过滤的事实。推荐模块只能通过这个接口取数，**不直连画像的表**。
- **纵深防御**：`facts`、`materials`、`contact_channels` 启用 Postgres 行级安全（RLS），以会话变量传入当前主体和用途；即使应用层写错了查询，也拿不到越权的数据。
- **权限矩阵测试**：对每种数据类型 × 五种受众 × 三种用途，各自写成用例，CI 必须全部通过。

## 4. 删除与保留

| 操作 | 效果 |
| --- | --- |
| 撤回一条事实 | 立即从主页和匹配中消失；发出 `profile.withdrawn`；推荐索引在 5 分钟内删除对应数据 |
| 删除一份材料 | 删除对象文件和解析正文；由它产生的事实保留（已经过本人确认），但出处显示为“已删除的材料” |
| 关闭“用于推荐” | 发出 `consent.changed`；推荐模块删除这个人的全部索引数据 |
| 删除对话 | 删除 `messages`；**同时通过 API 删除 LibreChat MongoDB 中对应的会话**（无头使用时 LibreChat 仍会保存消息） |
| 注销账号 | 15 天内删除全部个人数据（含对象存储和 LibreChat 中的副本），只保留法律要求的最少审计记录 |

**保留期限**：链接快照 90 天；审计日志 1 年；其余数据保存到用户删除为止。

**导出**：一键导出 profileData（JSON）、材料原件、测评结果和对话记录（ZIP）。
