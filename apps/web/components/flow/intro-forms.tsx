"use client";

import { useEffect, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { AtSign, FileText, Link2, Mail, MessageCircle, PenLine, Phone, Plus, QrCode, Smile, Upload, X } from "lucide-react";
import { GitHubIcon } from "./github-icon";
import { rejectReason } from "@/lib/materials";

/* ---------- 做过的东西：简历、GitHub、链接、其他，全部选填 ---------- */

export type Materials = { resume: string; /** 选中的简历文件：进场结束时真的上传 */ resumeFile?: File; repos: string[]; repoDraft: string; link: string; other: string };

export const noMaterials: Materials = { resume: "", repos: [], repoDraft: "", link: "", other: "" };

export function materialList(m: Materials) {
  return [m.resume, ...m.repos, m.repoDraft.trim(), m.link.trim(), m.other.trim()].filter(Boolean);
}

export function MaterialsForm({ value, onChange }: { value: Materials; onChange: (next: Materials) => void }) {
  const set = (patch: Partial<Materials>) => onChange({ ...value, ...patch });

  const addRepo = () => {
    const repo = value.repoDraft.trim();
    if (repo) set({ repos: value.repos.includes(repo) ? value.repos : [...value.repos, repo], repoDraft: "" });
  };
  // 在 GitHub 里按回车：把这个仓库记下，接着可以贴下一个
  const onRepoKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || !value.repoDraft.trim() || e.nativeEvent.isComposing) return;
    e.preventDefault();
    addRepo();
  };

  return (
    <div className="tp-bento">
      <label className="tp-tile tp-tile-resume" data-on={value.resume || undefined}>
        <FileText className="tp-tile-icon" aria-hidden />
        <b>简历</b>
        <span className="tp-tile-drop">
          <Upload aria-hidden />
          <span>{value.resume || "上传 PDF、Word 或 Markdown"}</span>
        </span>
        <input type="file" className="tp-hidden-file" accept=".pdf,.docx,.md,.txt,.html" aria-label="上传简历" onChange={(e) => {
            const file = e.target.files?.[0];
            const reason = file ? rejectReason(file) : undefined;
            set(file && !reason ? { resume: file.name, resumeFile: file } : { resume: "", resumeFile: undefined });
            if (reason) window.alert(reason);
          }} />
      </label>

      <div className="tp-tile tp-tile-github" data-on={value.repos.length || undefined}>
        <GitHubIcon className="tp-tile-mark" aria-hidden />
        <GitHubIcon className="tp-tile-icon" aria-hidden />
        <b>GitHub</b>
        {value.repos.length > 0 ? (
          <ul className="tp-repos" aria-label="已添加的仓库">
            {value.repos.map((repo) => (
              <li key={repo}>
                <span>{repo.replace(/^https?:\/\/(www\.)?github\.com\//, "")}</span>
                <button type="button" aria-label={`去掉 ${repo}`} onClick={() => set({ repos: value.repos.filter((r) => r !== repo) })}>
                  <X aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>放几个你得意的仓库</p>
        )}
        <span className="tp-tile-field">
          <input value={value.repoDraft} onChange={(e) => set({ repoDraft: e.target.value })} onKeyDown={onRepoKey} placeholder={value.repos.length ? "再贴一个仓库" : "贴仓库链接"} inputMode="url" aria-label="GitHub 仓库或主页链接" />
          {value.repoDraft.trim() && (
            <button type="button" aria-label="添加这个仓库" onClick={addRepo}>
              <Plus aria-hidden />
            </button>
          )}
        </span>
      </div>

      <label className="tp-tile tp-tile-link" data-on={value.link.trim() || undefined}>
        <Link2 className="tp-tile-icon" aria-hidden />
        <b>作品链接</b>
        <p>个人网站、作品集、文章</p>
        <span className="tp-tile-field">
          <input value={value.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://" inputMode="url" aria-label="作品链接" />
        </span>
      </label>

      <label className="tp-tile tp-tile-other" data-on={value.other.trim() || undefined}>
        <PenLine className="tp-tile-icon" aria-hidden />
        <b>其他</b>
        <textarea value={value.other} onChange={(e) => set({ other: e.target.value })} placeholder="得过的奖、正在做的事" rows={2} aria-label="其他" />
      </label>
    </div>
  );
}

/* ---------- 联系方式：只留在本机界面里，不传给 AI ---------- */

const KINDS = [
  { id: "wechat", label: "微信", icon: MessageCircle, placeholder: "输入微信号", mode: "text", qr: "微信二维码" },
  { id: "qq", label: "QQ", icon: Smile, placeholder: "输入 QQ 号", mode: "numeric", qr: "QQ 二维码" },
  { id: "phone", label: "手机号", icon: Phone, placeholder: "输入手机号", mode: "tel", qr: "" },
  { id: "email", label: "邮箱", icon: Mail, placeholder: "输入邮箱", mode: "email", qr: "" },
  { id: "other", label: "其他", icon: AtSign, placeholder: "飞书、小红书、Telegram…", mode: "text", qr: "二维码" },
] as const;

type Kind = (typeof KINDS)[number]["id"];

export type Contacts = Record<Kind, string> & { qr: Partial<Record<Kind, File>> };

export const noContacts: Contacts = { wechat: "", qq: "", phone: "", email: "", other: "", qr: {} };

const filled = (c: Contacts, kind: Kind) => !!(c[kind].trim() || c.qr[kind]);

export const hasContact = (c: Contacts) => KINDS.some((k) => filled(c, k.id));

export function ContactForm({ value, onChange }: { value: Contacts; onChange: (next: Contacts) => void }) {
  const [kind, setKind] = useState<Kind>("wechat");
  const [preview, setPreview] = useState("");
  const current = KINDS.find((k) => k.id === kind)!;
  const file = value.qr[kind];

  useEffect(() => {
    if (!file) return setPreview("");
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const pickQr = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (picked) onChange({ ...value, qr: { ...value.qr, [kind]: picked } });
  };

  return (
    <div className="tp-contact">
      <div className="tp-kinds" role="group" aria-label="联系方式类型">
        {KINDS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={kind === id} data-filled={filled(value, id) || undefined} onClick={() => setKind(id)}>
            <Icon aria-hidden />
            {label}
          </button>
        ))}
      </div>

      <input key={kind} className="tp-field" value={value[kind]} onChange={(e) => onChange({ ...value, [kind]: e.target.value })} placeholder={current.placeholder} inputMode={current.mode} aria-label={current.placeholder} autoComplete="off" />

      {current.qr && (
        <>
          <span className="tp-or">或者</span>
          <label className="tp-qrbox" data-on={preview ? true : undefined}>
            <span className="tp-qr-inner">
              {preview ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- 本机临时预览 */}
                  <img src={preview} alt={`你上传的${current.qr}`} />
                  <span className="tp-qr-change">换一张</span>
                </>
              ) : (
                <>
                  <span className="tp-qr-frame" aria-hidden>
                    <QrCode />
                    <i />
                  </span>
                  <b>上传{current.qr}</b>
                  <small>点一下，从相册里选</small>
                </>
              )}
            </span>
            <input key={kind} type="file" className="tp-hidden-file" accept="image/*" onChange={pickQr} />
          </label>
        </>
      )}
    </div>
  );
}
