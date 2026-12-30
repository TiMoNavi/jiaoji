import {
  findBlock,
  RecordConfig,
  WindowApproval,
  windowDigest,
  type BlockDescription,
} from "@jiaoji/schema";

const fields = new Set(["icon", "opens_at", "closes_at", "window_approval", "notify"]);

export const windowConfig = RecordConfig.safeExtend({
  window_approval: WindowApproval.optional(),
}).refine((config) => Object.keys(config).every((key) => fields.has(key)));

export function allowsNotify(block: BlockDescription) {
  return (
    block.external?.permissions.includes("notify.request") &&
    block.notifications.includes("activity_update")
  );
}

/** 两方授权都绑定说明和脚本的完整指纹。每次判断时读取平台名单，撤销立即生效。 */
export function windowApproved(kind: string, config: unknown, kindVersion?: number) {
  const block = findBlock(kind);
  const digest = windowDigest(kind);
  if (
    !digest ||
    block?.engine !== "external" ||
    block.external?.protocol !== 1 ||
    block.version !== kindVersion
  )
    return false;
  const settings = windowConfig.safeParse(config).data;
  if (!settings) return false;
  const approval = settings.window_approval;
  if (approval?.version !== kindVersion || approval.digest !== digest) return false;
  if (settings.notify !== undefined && !allowsNotify(block)) return false;
  const entry = `${kind}@${kindVersion}:${digest}`;
  const allowed = process.env.JIAOJI_WINDOW_ALLOWLIST ?? "";
  return allowed.split(",").some((item) => item.trim() === entry);
}
