# 升级后逐表对照

2026 年 12 月 30 日。用 16 个迁移单元还原合并前提交 `00331532` 的 68 条迁移，逐个校验时间和摘要。在新建的本机 PostgreSQL 17 测试实例中给每张表写入虚构样本，运行合并后的 70 条迁移记录并复跑。旧版共 72 张表、85 行，三张临时表共 5 行已按设计移除。保留的 69 张表、80 行、508 个原字段逐行一致。未使用真实用户数据。

[迁移与检查脚本](../../scripts/e2e/merge/upgrade.mjs) / [表结构和数据比较](../../scripts/e2e/merge/upgrade-snapshot.mjs) / [在本机复现](../../scripts/e2e/README.md)

下面摘录 `E2E_MERGE_UPGRADE=1 pnpm e2e` 的逐表输出，只去掉本机运行器附加的单库标记。

```text
activity.activities 1 → 1 行，12 个持久列逐行一致
activity.activity_actions 1 → 1 行，7 个持久列逐行一致
activity.activity_feedback 1 → 1 行，6 个持久列逐行一致
activity.content_reports 1 → 1 行，14 个持久列逐行一致
activity.feedback_totals 1 → 1 行，7 个持久列逐行一致
agent.agent_runs 1 → 1 行，9 个持久列逐行一致
agent.conversations 1 → 1 行，10 个持久列逐行一致
agent.messages 1 → 1 行，8 个持久列逐行一致
agent.runtime_agents 1 → 1 行，4 个持久列逐行一致
agent.tool_calls 1 → 1 行，8 个持久列逐行一致
assistant.assistants 1 → 1 行，9 个持久列逐行一致
assistant.capability_calls 1 → 1 行，9 个持久列逐行一致
contact.contact_access_log 1 → 1 行，5 个持久列逐行一致
contact.contact_channels 1 → 1 行，8 个持久列逐行一致
contact.contact_grants 1 → 1 行，16 个持久列逐行一致
contact.contact_qr_codes 2 → 2 行，6 个持久列逐行一致
contact.introduction_totals 1 → 1 行，3 个持久列逐行一致
event.event_chat_edits 1 → 1 行，5 个持久列逐行一致
event.event_post_comments 1 → 1 行，5 个持久列逐行一致
event.event_post_images 1 → 1 行，10 个持久列逐行一致
event.event_post_likes 1 → 1 行，3 个持久列逐行一致
event.event_post_reports 1 → 1 行，12 个持久列逐行一致
event.event_posts 1 → 1 行，10 个持久列逐行一致
event.event_profiles 1 → 1 行，4 个持久列逐行一致
event.events 2 → 2 行，26 个持久列逐行一致
event.issued_invite_codes 2 → 2 行，1 个持久列逐行一致
event.join_checks 旧占位 1 行 → 表已移除
file.files 1 → 1 行，15 个持久列逐行一致
file.profile_media 1 → 1 行，4 个持久列逐行一致
identity.consents 1 → 1 行，5 个持久列逐行一致
identity.handle_redirects 1 → 1 行，3 个持久列逐行一致
identity.identities 1 → 1 行，6 个持久列逐行一致
identity.identity_flows 1 → 1 行，3 个持久列逐行一致
identity.identity_rate_limits 1 → 1 行，3 个持久列逐行一致
identity.identity_sessions 1 → 1 行，3 个持久列逐行一致
identity.user_avatars 1 → 1 行，5 个持久列逐行一致
identity.users 3 → 3 行，7 个持久列逐行一致
match.feedback_totals 1 → 1 行，2 个持久列逐行一致
match.match_picks 1 → 1 行，17 个持久列逐行一致
match.meeting_feedback 1 → 1 行，6 个持久列逐行一致
match.model_calls 1 → 1 行，6 个持久列逐行一致
match.need_totals 1 → 1 行，2 个持久列逐行一致
match.needs 1 → 1 行，13 个持久列逐行一致
match.sharing_feedback 1 → 1 行，7 个持久列逐行一致
material.link_snapshots 1 → 1 行，7 个持久列逐行一致
material.material_chunks 1 → 1 行，4 个持久列逐行一致
material.material_redactions 1 → 1 行，4 个持久列逐行一致
material.materials 1 → 1 行，16 个持久列逐行一致
material.media 1 → 1 行，9 个持久列逐行一致
notify.delivery_queue 1 → 1 行，10 个持久列逐行一致
notify.notifications 1 → 1 行，9 个持久列逐行一致
onboarding.onboarding_profiles 1 → 1 行，4 个持久列逐行一致
profile.builder_sessions 1 → 1 行，7 个持久列逐行一致
profile.fact_revisions 1 → 1 行，8 个持久列逐行一致
profile.facts 1 → 1 行，14 个持久列逐行一致
profile.layouts 1 → 1 行，8 个持久列逐行一致
profile.profile_heads 1 → 1 行，4 个持久列逐行一致
profile.profile_snapshots 1 → 1 行，4 个持久列逐行一致
profile.publications 1 → 1 行，9 个持久列逐行一致
roster.access_log 1 → 1 行，5 个持久列逐行一致
roster.claim_reservations 旧占位 3 行 → 表已移除
roster.entries 4 → 4 行，15 个持久列逐行一致
roster.registration_answers 1 → 1 行，6 个持久列逐行一致
roster.registration_checks 旧占位 1 行 → 表已移除
roster.registration_clearances 1 → 1 行，5 个持久列逐行一致
roster.registration_forms 1 → 1 行，5 个持久列逐行一致
roster.roster_totals 1 → 1 行，3 个持久列逐行一致
roster.rosters 1 → 1 行，5 个持久列逐行一致
roster.student_applications 1 → 1 行，5 个持久列逐行一致
shared.outbox 1 → 1 行，6 个持久列逐行一致
shared.processed_events 1 → 1 行，3 个持久列逐行一致
signup.event_members 4 → 4 行，9 个持久列逐行一致
```

另查三个临时字段 `roster_change`、`roster_change_until`、`latest_join` 已移除。名单的 `legacy_admission_user_id` 只保留已开始且未确认归属的旧申请所需编号。比较不依赖行顺序，会捕获空值、字节、精度、重复行和标记落在错误行等变化。
