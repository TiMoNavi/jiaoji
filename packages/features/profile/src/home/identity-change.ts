import { api, errorText } from "@jiaoji/api-client";
import { DisplayNameInput, Handle, MyHome } from "@jiaoji/schema";

type ApplyHome = (updated: MyHome) => void;

function nextAddress(home: MyHome, input: string) {
  const handle = input.trim().toLowerCase();
  if (handle === (home.handle ?? "")) return;
  const result = Handle.safeParse(handle);
  if (!result.success)
    throw new Error(
      "请核对主页地址。用 3 到 24 位小写字母或数字，减号只能单个放在中间，不能用保留地址。",
    );
  return result.data;
}

async function readHome(id: string, body?: Pick<MyHome, "display_name">) {
  const result = await api<unknown>(
    "/me",
    body ? "PATCH" : "GET",
    body,
    AbortSignal.timeout(15_000),
  );
  const parsed = MyHome.safeParse(result);
  if (!parsed.success || parsed.data.id !== id) throw new Error("未能核对当前账号，请刷新后重试。");
  return parsed.data;
}

async function renamePage(home: MyHome, handle: string, apply: ApplyHome) {
  const reply = await api<{ id: string; handle: string }>(
    "/account/handle",
    "PATCH",
    { handle },
    AbortSignal.timeout(15_000),
  );
  if (reply?.id !== home.id || reply.handle !== handle)
    throw new Error("主页地址变更结果未能核对，请刷新确认。");
  // 地址已变，公开资格要等主页服务返回，不能继续提供旧链接。
  apply({ ...home, handle, share_path: null });
  try {
    const latest = await readHome(home.id);
    if (latest.handle !== handle) throw new Error("主页尚未更新");
    apply(latest);
  } catch {
    throw new Error("主页地址已保存，暂时读不到新主页，请刷新页面。");
  }
}

export async function saveIdentity(home: MyHome, name: string, input: string, apply: ApplyHome) {
  const next = DisplayNameInput.safeParse({ display_name: name });
  if (!next.success) throw new Error("昵称请填 1 到 16 个字。");
  const address = nextAddress(home, input);
  const changed = next.data.display_name !== home.display_name;
  const current = changed ? await readHome(home.id, next.data) : home;
  if (changed) apply(current);
  if (!address) return;
  try {
    await renamePage(current, address, apply);
  } catch (failure) {
    const reason = errorText(failure);
    const hint = reason.includes("已被占用") ? "，请换一个地址再保存。" : "";
    throw new Error((changed ? "昵称已保存。" : "") + reason + hint, { cause: failure });
  }
}
