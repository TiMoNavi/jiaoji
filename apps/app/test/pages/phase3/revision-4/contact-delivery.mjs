import { isDeepStrictEqual } from "node:util";

export function expectedKinds(peer) {
  return [...peer.codes.filter((row) => row.shared).map(({ kind }) => kind), "email"].sort();
}

function panelIssue(panel, record, peer) {
  if (record.kind !== "联系栏" || record.status !== 200) return;
  if (panel?.pub_no !== peer.version) return "发布版不符";
  if (
    !Array.isArray(panel.items) ||
    !panel.items.every((row) => row?.kind && Object.keys(row).length === 1)
  )
    return "返回了额外字段";
  const kinds = panel.items.map((row) => row.kind).sort();
  if (!isDeepStrictEqual(kinds, expectedKinds(peer))) return "联系项目范围不符";
  if (!record.viewer) {
    const ids = [panel.viewer_id, panel.peer_id, panel.event_id, panel.grant_id];
    if (panel.state !== "guest" || ids.some(Boolean)) return "访客身份不符";
    return;
  }
  if (!["different", "available", "incoming", "outgoing"].includes(panel.state))
    return "授权状态不符";
  if (record.event && panel.event_id !== record.event) return "活动不符";
  if ((panel.state === "different") === !!panel.event_id) return "同场范围不符";
  if (["incoming", "outgoing"].includes(panel.state) !== !!panel.grant_id) return "申请标识不符";
  if (
    panel.viewer_id !== record.viewer ||
    (panel.peer_id !== peer.id && !(panel.state === "different" && panel.peer_id === undefined))
  )
    return "阅读账号或对方不符";
}

export function profileSurface(url, peer) {
  const base = "/api/profiles/" + encodeURIComponent(peer.handle);
  if (url.pathname === base) return "summary";
  if (url.pathname === base + "/page") return "profile";
}

export function deliveryIssue(data, record, peer) {
  if (record.status !== 200) return;
  if (record.surface === "profile") {
    const { owner, meta } = data?.profile ?? {};
    if (owner?.handle !== peer.handle || meta?.publishedNo !== peer.version)
      return "主页身份或版本不符";
    const views = record.viewer ? ["event", "member"] : ["anyone"];
    if (!views.includes(data.viewer) || meta.view !== data.viewer) return "主页读者范围不符";
  }
  if (record.surface === "summary") {
    if (data?.handle !== peer.handle || data.is_owner !== false) return "主页摘要身份不符";
    if (!Array.isArray(data.contacts) || data.contacts.length) return "主页摘要包含未授权渠道";
  }
  return panelIssue(data, record, peer);
}
