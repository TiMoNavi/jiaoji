# 3B 修订的分工和独立核对

2027-01-01 · [本次交付](revision.md) · [实测清单](revision-checks.md) · [改代码之前的分工和旧栏目表](https://github.com/TiMoNavi/jiaoji/commit/560960ac0579046978e110ab0936ec7ec546d46a)

本轮共开 **192 个子代理会话**。下表有名可对的 191 个，其中 64 个做实现、准备或接手复验，127 个只读。另有最初核对旧入口的 0R，交接时只留下工作内容，未计入具名数。主代理不在总数内。按会话去重，同一个只读审查人核对两处也只计一次。

## 哪些一起做

- 2026-12-30 22:54 先合入主线 `3233acd8`，用浏览器点完样稿。22:57 在 `560960ac` 先写任务、文件范围、依赖、验收和旧栏目去向。先合并活动锁，再将公用接口约定和迁移一起合入，后面几组用相同的定义。

- 2026-12-30 23:13 至 23:37，发布、管理、活动状态、候补四个作者的工作同时进行。模板、通知、填表、广场、海报及旧数据核对分批接替。并行写代码的上限是四个子代理，各用自己的任务分支和工作树。授权、模板、通知、页面等分别由未参与编写的会话检查。

- 2027-01-01 01:28 至 01:38，四组交错检查旧活动和权限、并发与通知、手机办休闲局、电脑办课程。发现后另开作者修复，换独审复核。02:16 和 02:27 分别核对首批截图和复拍结果，交付说明再分开审。

- 整仓检查、Docker、浏览器录屏各自排队。主代理负责公用格式、合并、付费的模型验证、实库联调、录屏和交付。单库和分库使用不同实例，升级再另跑一次，避免测试角色和数据彼此影响。

## 怎样看下表

北京时间。按任务开工日分组。2026-12-30 表中的 00 时均为 2026-12-31。`23:12–37` 表示 23:12 到 23:37。时间包括阅读、等待、试验和交接，不等于持续写代码的时间。只留一端的按当时记录填写。`主` 指主代理。分到任务但只做准备的也列出，后续由新会话接手。分支、提交和检查摘要见[进度记录](../progress.md)。

## 2026-12-30

| 工作 | 作者或准备 | 只读走查、独审或复审 |
| --- | --- | --- |
| 0R 核对旧入口 | — | 未署名，记录未精确到分钟 |
| 0 统一活动锁 | 主 22:59–23:01 | `r57_review_combined_lock` 23:01–02 |
| 0 约定公共格式 | 主 23:05–12 | `r57_read_contracts_0` 23:08–10，`r57_schedule_joint_check` 23:10–11 |
| 1R、1S 广场及服务调用 | — | `r57_plaza_read_latency` 23:12–15，`r57_cross_service_read` 23:12–20 |
| 1A 发布及重试 | `r57_a_publish_first` 23:12–37，`r57_publish_retry_fresh` 23:40–51 | `r57_review_publish` 时间未记，`r57_review_retry_second` 23:49–51 |
| 1B 管理 | `r57_b_manage_new` 23:13–46 | `r57_review_console_first` 23:40–46 |
| 1C 活动状态 | `r57_c_event_lifecycle` 23:13–51 | `r57_readiness_member_reads` 23:34–41，`r57_independent_ready` 23:46 起 |
| 1D 候补 | `r57_d_admission_queue` 23:12–13 间开工，23:53 提交 | `r57_read_queue_and_gate` 23:34–42，`r57_queue_review_server`、`r57_queue_review_display` 均 23:46 起，`r57_undo_final_review` 23:54 起 |
| 2R1、2R2 取材及旧测试 | — | `r57_inputs_draft_reader` 23:21–26，`r57_test_impact_reader` 同期 |
| D129–131 | 主 | `r57_decision_review` 23:28 |
| 2 契约补充 | 主 23:37–40 | `r57_review_contracts_next` 23:39–40 |
| 1C/D 旧场签到 | 主 23:51–57 | `r57_review_old_sessions` 23:53–54，`r57_gate_setup_final` 23:55–56 |
| 2K 广场 | `r57_k_plaza_timing` 23:54–57 | `r57_plaza_against_logs` 23:57–58 |
| 2E 模板 | `r57_e_types_fresh` 23:47–00:01 | `r57_review_template_roles` 23:55–00:01 |
| 2G 通知 | `r57_g_notices` 23:51–00:09 | `r57_review_notice_once` 00:02–08，`r57_read_second_attempt` 00:16–20 |
| 1D 补签重试及回读 | `r57_d_after_retry` 23:57–00:06，`r57_resolve_attendance_reply` 00:10–14 | `r57_check_old_action` 00:06–08，`r57_read_mark_reply` 00:14–15 |
| 2F 填表与回顾 | `r57_f_event_fields` 23:58–00:25 | `r57_f_verify_fill` 00:17–23，`r57_f_verify_recap` 00:17–20 |

## 2026-12-31

| 工作 | 作者或准备 | 只读走查、独审或复审 |
| --- | --- | --- |
| 2R3、2R4 步骤及权限 | — | `r57_check_steps_legacy`、`r57_check_publish_locked` 00:01–05 |
| 2H 参加者 | `r57_h_member_entry` 00:01–23 | `r57_h_review_states` 00:17–23 |
| 2L/X 首写约定 | 主 00:07–13 | `r57_review_preconditions` 00:09–10 |
| 2W 比赛 | `r57_w_competition_boards` 00:13–31 | `rr57_read_competition` 00:27–30 |
| 2Z 旧审批 | 主 00:16–28 | `rr57_read_old_pending` 00:27–28 |
| 2I 海报 | `r57_i_poster_faces` 00:18–34 | `rr57_read_public_credit` 00:27–34 |
| 2L1 名单 | `rr57_roster_transaction` 00:26–47 | `rr57_read_roster_once` 00:40–45，`rr57_read_roster_status` 00:40–43 |
| 2L2 发布 | `rr57_verified_publish` 00:28–49，`rr57_retry_account` 00:55 起 | `rr57_read_publishing` 00:41–45，`rr57_read_publishing_ui` 00:41–46，`rr57_read_publish_recovery` 00:48–51，`rr57_read_account_conflict` 01:06 起 |
| 2L 回执 | 主 00:33–34 | `rr57_read_roster_field` 00:33–35 |
| 2F1/Z 名称及作品 | 主 00:34–40 | `rr57_read_title_guard` 00:37–38，`rr57_read_staying` 00:37–39 |
| 2X 步骤 | `rr57_program_configuration` 00:35–47 | `rr57_read_program` 00:45–48 |
| 2P 公告 | `rr57_audience` 00:40–01:00 | `rr57_read_notice_service` 00:50–53，`rr57_read_notice_screen` 00:53–58 |
| 2P/W1 共享字段 | 主 00:44–45 | `rr57_read_notice_fields` 00:44–45 |
| 2U 升级及并发 | `rr57_migration_race` 00:47 起 | `rr57_read_legacy_upgrade` 01:00–04，`rr57_read_queue_integration` 01:04 起 |
| 2S 网关 | `rr57_api_fixtures` 00:48 起 | `rr57_read_test_tx` 00:50–51，`rr57_read_api_matrix` 01:00–07 |
| 2Z1 再申请 | `rr57_reapply_answers` 00:49–56 | `rr57_read_admission_roundtrip` 00:45–48，`rr57_read_reapply_outcome` 00:55–57 |
| 2Z2 入场历史 | 主 01:01–07 | `rr57_read_undated_entry` 01:03–04 |
| 2M 取消后读取准备 | `rr57_reports` 01:05 起 | — |
| 2A、交接复查 | — | `r57fresh_read_schedule` 15:58–16:00，`r57fresh_read_staff` 15:58–16:00 |
| 2U 升级及并发复审 | — | `r57fresh_read_queue` 15:58–16:01 |
| 2S 网关复验 | `r57fresh_api` 15:58–16:03 | `r57fresh_review_api` 16:02–04 |
| 2L2 发布复验 | `r57fresh_account` 15:58–16:08 | `r57fresh_review_publish` 16:02–08 |
| 2J 失败诊断 | `r57fresh_failure` 15:58–16:10 | `r57fresh_review_failure` 16:05–10 |
| 2U2 入场历史升级 | `r57fresh_upgrade_history` 16:03–08 | `r57fresh_read_history` 16:09–11 |
| 2P 旧草稿 | 主 16:08–12 | `r57fresh_read_old_notice` 16:09–11 |
| 2M 导出及反馈 | `r57fresh_reports` 15:58–16:14 前 | `r57fresh_review_reports` 16:07–11，`r57fresh_review_contacts` 16:07–10 |
| 2T 联调准备 | `r57fresh_e2e` 16:09–14 前 | — |
| 2O 现场准备 | `r57fresh_live` 16:10–14 前 | — |
| 2N 路由准备 | `r57fresh_routes` 16:12–14 前 | — |
| 2M 已暂存内容复验 | 主 21:41–51 | `re57_confirm_report_bundle` 21:43–47 |
| 2O、2W1、2A 现场 | `re57_live_board` 21:41–57 | `re57_review_board` 21:50–57 |
| 2R5 名单交付 | — | `re57_read_directory` 21:49–52 |
| 2L3 公共约定 | 主 21:57–59 | `re57_read_contracts` 21:58–22:00 |
| 2N 旧入口和侧栏 | `re57_host_routes` 21:41–22:01 | `re57_review_routes` 21:51–22:01 |
| 2Q 举报 | `re57_moderation` 21:41–22:01 | `re57_review_moderation` 21:51–59，`re57_review_moderation_tip` 22:01 起 |
| 2T 联调 | `re57_end_to_end` 21:40–22:02 前 | `re57_review_e2e` 21:51–22:02 前 |
| 2Y1 试图 | `re57_publish_polish` 22:00–22:02 前 | — |

## 2027-01-01

| 工作 | 作者或准备 | 只读走查、独审或复审 |
| --- | --- | --- |
| 2Q 举报复审 | — | `jan57_modcheck` 01:03–06 |
| 2L4 范围复核 | `jan57_directory` 01:02–10 | `jan57_audit_people` 01:07–09 |
| 2Y1 窄屏与焦点 | `jan57_publish` 01:03–12 | `jan57_audit_wizard` 01:09–12 |
| 2L5 真实配置 | `jan57_entrystatus` 01:02–14 | `jan57_audit_configured` 01:10–13 |
| 2T 联调脚本收尾 | `jan57_e2e` 01:02–16 | `jan57_audit_e2e` 01:07–16 |
| 2N2 统一建场示例 | 主 01:08 基线、01:14–17 | `jan57_audit_planner` 01:15–16 |
| 2Y3 横屏 | 主 01:14 定位、01:17–19 | `jan57_audit_short` 01:17–18 |
| 2V2 下载原图回归 | `jan57_pixels` 01:17–21 | `jan57_audit_posters` 01:20–22 |
| 2D1 开发文档 | 主 01:20–26 | `jan57_audit_refs` 01:23–25 |
| 2Y2 管理细节 | `jan57_console` 01:10–29 | `jan57_audit_console` 01:19–29 |
| 3C 旧活动和权限 | — | `jan57_gate_permissions` 01:28–30 |
| 3D 并发与通知 | — | `jan57_gate_notices` 01:29–31 |
| 3D2 候补补答核实 | — | `jan57_requalify` 01:33–36 |
| 3A 初次办休闲局 | — | `jan57_walkphone` 01:30–38 |
| 3B 初次办课程 | — | `jan57_walkdesk` 01:30–37 |
| 2V1 页面回归 | `jan57_browserpaths` 01:12–41 | `jan57_audit_browser` 01:23–32、`jan57_audit_journeys` 01:23–40 |
| 3D1 改期与通知预告 | `jan57_times` 01:33–43 | `jan57_audit_times` 01:39–43 |
| 3A1 发布后看邀请 | `jan57_inviteview` 01:33–43 | `jan57_audit_inviteview` 01:39–43 |
| 3B2 名单变化与补答标识 | 主 01:41–45 | `jan57_audit_roster_event` 01:42–43、`jan57_audit_clearance` 01:44–45 |
| 3B1 待核验直达 | `jan57_inbox` 01:35–46 | `jan57_audit_inbox` 01:40–45 |
| 3A3 休闲局新场 | `jan57_casual` 01:43–51 | `jan57_audit_casual` 01:46–49 |
| 3D3 候补补答 | `jan57_answerseat` 01:43–51 | `jan57_audit_answerseat` 01:46–51 |
| 3D4 实库补答脚本 | `jan57_e2answers` 01:49–55 | `jan57_audit_replye2e` 01:54–55 |
| 3B3 名单更新 | `jan57_signal` 01:47–57 | `jan57_audit_signal` 01:52–57 |
| 3A2 管理邀请 | `jan57_host_preview` 01:45–49 | `jan57_audit_hostpreview` 01:49–51 |
| 3A2a 换码与弹窗 | `jan57_recode` 01:51–59 | `jan57_audit_recode` 01:54–58 |
| 3B4 已核验展示 | `jan57_verified` 01:51–59 | `jan57_audit_verified` 01:56–58 |
| 3D4a 收件用例装配 | `jan57_offline501` 01:58–02:01 | `jan57_audit_501` 02:01–02 |
| 3V1 名单脚本 | `jan57_scripts_roster` 01:55–02:00 | `jan57_audit_enroll` 01:58–02:01 |
| 3V1a 名单与回执 | `jan57_contractfix` 02:03–10 | `jan57_audit_rostercontract` 02:02–03、`jan57_newaudit_rosterfix` 02:07–10 |
| 3V 管理页双端脚本 | `jan57_mgmtproof` 02:00–09 | `jan57_audit_mgmtproof` 02:03–07、`jan57_newaudit_managementfinal` 02:10–11 |
| 3A4 名额提醒 | `jan57_capacity` 01:59–02:12 | `jan57_newaudit_capacity` 02:06–12 |
| 3C5 只限名单不给助手报上限 | `jan57_hosts_limit` 02:10–13 | `jan57_newaudit_hosts` 02:11–13 |
| 3A5 预览回焦 | `jan57_invite_refocus` 02:09–15 | `jan57_newaudit_refocus` 02:12–15 |
| 最终验图第一轮 | — | `jan57_images_phone` 02:16、`jan57_images_desk` 02:16 |
| 3B6 侧栏提示 | `jan57_side_invite` 02:18–20 | `jan57_check_endedlabels` 02:19–20 |
| 3B5 原定和实际结束时间 | `jan57_end_plan` 02:18–23 | `jan57_check_endedlabels` 02:20–23 |
| 图册与录屏 | 主 02:14–29 | `jan57_review_album` 02:27–29、`jan57_review_retake` 02:27–28 |
| 评审入口、交接和产品描述 | 主 02:30–40 | `jan57_audit_delivery_product` 02:37–39 |
| 清单、时间和证据 | 主 02:30 起 | `jan57_audit_delivery_qa` 02:41–45、`jan57_audit_delivery_team` 02:42–43 |
| 3V2R 发布角色范围 | — | `j57_postcheck_ownership` 11:53–54 |
| 3V2 名单角色投递及旧授权复验 | `j57_postcheck_publisher` 11:53–55 | `j57_publisher_final_reader` 11:56 |
| 交付复核与本机检查总数 | 主 13:00–03 | `j57_delivery_verified` 13:01–02 |
| 3V3R 两例超时与并行量 | — | `j57_ci_qr_read` 13:18–19、`j57_ci_home_read` 13:18–19、`j57_ci_sched_read` 13:18–19 |
| 3V3 限制测试并行量 | `j57_ci_bound` 13:20 | `j57_ci_cap_audit` 13:20–21 |
| 3V3 复验记录、覆盖范围和分工 | 主 13:33–36 | `j57_ci_delivery_review` 13:35–36 |
