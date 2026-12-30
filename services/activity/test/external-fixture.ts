import { blockDefinition, windowDigest } from "@jiaoji/schema";

export const kind = "echo_wall";
export const block = blockDefinition(kind);
export const approval = { version: block.version, digest: windowDigest(kind)! };
export const config = { window_approval: approval };
export const entry = `${kind}@${block.version}:${approval.digest}`;
export const allowlist = "JIAOJI_WINDOW_ALLOWLIST";
export const unavailable = { mine: [], unavailable: true };
export const values = { note: "下次用纸折一座小桥" };
