import { fetchLabState } from "@jiaoji/api-client";
import type { Metadata } from "next";
import { readFile } from "node:fs/promises";
import { Suspense } from "react";
import {
  ProfilePage,
  checkComposition,
  labDraftToProfile,
  type LabLens,
  type LabState,
} from "@jiaoji/blocks";
import { filterProfile } from "@jiaoji/policy";
import type { TemplateId } from "@jiaoji/schema";
import "@jiaoji/motion/styles.css";
import "@jiaoji/blocks/styles.css";
import "@jiaoji/blocks/amber.css";
import { LiveRefresh } from "./live-refresh";

export const metadata: Metadata = { title: "实验台草稿预览 · 交集（开发）" };

/** 实验台里每个活动的镜头（与 infra/librechat/profile-lab/events.json 一致） */
const LENS: Record<string, LabLens> = {
  hackathon: "hackathon",
  "ai-hack": "hackathon",
  academic: "academic",
  casual: "casual",
  pro: "pro",
};

/**
 * 读实验台草稿：
 * - LAB_STATE_FILE：本地 state.json 文件（离线或测试用）；
 * - 否则请求 LAB_STATE_URL（默认实验台预览服务的 /state，需要先把 3082 端口转发到本机）。
 */
async function loadLabState(): Promise<LabState> {
  const file = process.env.LAB_STATE_FILE;
  if (file) return JSON.parse(await readFile(file, "utf8")) as LabState;
  const url = process.env.LAB_STATE_URL ?? "http://127.0.0.1:3082/state";
  return fetchLabState<LabState>(url);
}

type Search = { template?: string; view?: string; live?: string };

function labPreviewData(state: LabState, template?: string, view?: string) {
  const lens = LENS[state.eventId ?? ""] ?? "pro";
  const { profile, skipped, counts } = labDraftToProfile(state, { lens });
  const asVisitor = view === "anyone";
  const shown = asVisitor
    ? filterProfile(profile, { kind: "anyone" }, { ownerAgeBand: "adult", sharedEvent: false })
    : profile;
  const issues = checkComposition(shown);
  const tpl = template === "manual" || template === "card" ? (template as TemplateId) : undefined;
  return { profile, skipped, counts, asVisitor, shown, issues, tpl };
}

type LabPreviewData = ReturnType<typeof labPreviewData>;

const detailStyle = {
  position: "fixed",
  left: 12,
  bottom: 12,
  zIndex: 50,
  maxWidth: 320,
  maxHeight: "50vh",
  overflow: "auto",
  padding: "8px 12px",
  font: "12px/1.6 system-ui, sans-serif",
  background: "rgba(19,17,28,.88)",
  color: "#fff",
  borderRadius: 12,
} as const;

function labDetails(state: LabState, data: LabPreviewData) {
  const { profile, skipped, counts, asVisitor, issues, tpl } = data;
  return (
    <details style={detailStyle}>
      <summary style={{ cursor: "pointer" }}>
        实验台草稿 · {state.eventId} · {state.stage}
        {skipped.length > 0 ? ` · ${skipped.length} 条没渲染` : ""}
        {issues.length > 0 ? ` · ${issues.length} 条选用提示` : ""}
      </summary>
      <div>
        {Object.entries(counts)
          .map(([b, c]) => `${b} ${c.used}/${c.received}`)
          .join(" · ")}
      </div>
      <div style={{ opacity: 0.8 }}>
        模板 {tpl ?? profile.layout.template} · {asVisitor ? "访客视角" : "本人视角"}
      </div>
      {skipped.map((s) => (
        <p key={s.id} style={{ margin: "4px 0" }}>
          {s.block}（{s.id}）：{s.reason}
        </p>
      ))}
      {issues.map((i, k) => (
        <p
          key={k}
          style={{ margin: "4px 0", color: i.severity === "error" ? "#ffb4b4" : "#ffe29a" }}
        >
          [{i.rule}] {i.message}
        </p>
      ))}
      <div style={{ marginTop: 6, opacity: 0.7 }}>
        ?template=manual|card · ?view=anyone · ?live=3（自动刷新）
      </div>
    </details>
  );
}

async function Lab({ searchParams }: { searchParams: Promise<Search> }) {
  const { template, view, live } = await searchParams;
  let state: LabState;
  try {
    state = await loadLabState();
  } catch (e) {
    return (
      <main style={{ maxWidth: 640, margin: "64px auto", padding: 20, lineHeight: 1.8 }}>
        <h1>读不到实验台草稿</h1>
        <p>{e instanceof Error ? e.message : String(e)}</p>
        <p>
          先把实验台预览服务（3082）转发到本机，或设置环境变量 <code>LAB_STATE_FILE</code>
          指向一份 state.json。
        </p>
      </main>
    );
  }
  const data = labPreviewData(state, template, view);
  const { shown, tpl } = data;
  return (
    <>
      {live ? <LiveRefresh seconds={Number(live) > 0 ? Number(live) : 3} /> : null}
      <ProfilePage profile={shown} template={tpl} mediaUrl={(id) => `/mock-media/media/${id}`} />
      {labDetails(state, data)}
    </>
  );
}

export default function LabPreview({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <Suspense fallback={<p style={{ padding: 24 }}>读取实验台草稿…</p>}>
      <Lab searchParams={searchParams} />
    </Suspense>
  );
}
