import { blockDefinition, AUTOMATION_ATTEMPT_FEN, type ActivityKind } from "@jiaoji/schema";
import { labels } from "../external/view";

export function ModulePermissions({ kind }: { kind: ActivityKind }) {
  const { external, automation } = blockDefinition(kind);
  if (automation)
    return (
      <div className="act-hint" role="status">
        <strong>仅主办方可发起和查看</strong>
        <p>只读取当次手写笔记。确认后可复制，不会自动发布。</p>
        <p>
          每次请求预留 {AUTOMATION_ATTEMPT_FEN} 分，重试另计。本场同类板块共用{" "}
          {automation.maximumFen} 分额度，删除重建也共用。添加后默认关闭。
        </p>
      </div>
    );
  if (!external) return null;
  return (
    <div className="act-hint" role="status">
      <strong>这个外部窗口申请以下权限</strong>
      <ul>
        {external.permissions.map((key) => (
          <li key={key}>{labels[key]}</li>
        ))}
      </ul>
      <p>添加后默认关闭。在设置里核对并同意本版权限后才能打开。</p>
    </div>
  );
}
