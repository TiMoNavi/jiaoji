# 从访谈到草稿

黑客松参与者说「我维护一个把传感器日志转成 CSV 的命令行工具，现在是个人原型」。先用一条来源明确的事实保存作品。

```json
{
  "ops": [
    {
      "op": "add",
      "block": "projects",
      "text": "维护传感器日志转 CSV 的命令行工具，目前是个人原型",
      "value": { "title": "传感器日志转 CSV", "stage": "prototype" },
      "src": { "kind": "interview", "turn": 2 }
    }
  ]
}
```

服务返回作品事实 ID 后，只有在本人明确愿意帮助时，新增 `offers` 并将该 ID 写进 `value.backedBy`。

用户后来补充「那个工具是校内小组三人做的，我负责命令行接口」。用 `set` 更新同一条事实，`src.kind` 为 `user_edit`。将 `value` 和 `text` 同时调整，避免旧说法留在摘要。

「周六前希望找懂 ESP32 的队友」用新的 `seeking` 事实记录，带 `scope: "event"`。本场意图继续由服务端裁剪，公开访客只看发布后可见的事实。
