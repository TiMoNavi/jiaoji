"use client";

import { useState, type KeyboardEvent } from "react";
import {
  FileText,
  Link2,
  Mail,
  MessageCircle,
  PenLine,
  Phone,
  Plus,
  Upload,
  X,
} from "lucide-react";
import { checkContactValue } from "@jiaoji/schema";
import type { ContactKind } from "@jiaoji/schema";
import { api } from "@jiaoji/api-client";
import { contactCodeWritePath } from "@jiaoji/web-kit/contacts";
import { GitHubIcon } from "./github-icon";
import { rejectReason } from "@jiaoji/web-kit/lib/materials";

/* ---------- 做过的东西：简历、GitHub、链接、其他，全部选填 ---------- */

export type Materials = {
  resume: string;
  /** 选中的简历文件：进场结束时真的上传 */ resumeFile?: File;
  repos: string[];
  repoDraft: string;
  link: string;
  other: string;
};

export const noMaterials: Materials = { resume: "", repos: [], repoDraft: "", link: "", other: "" };

export function materialList(m: Materials) {
  return [m.resume, ...m.repos, m.repoDraft.trim(), m.link.trim(), m.other.trim()].filter(Boolean);
}

type EditMaterials = (patch: Partial<Materials>) => void;

function resumeField(value: Materials, set: EditMaterials) {
  return (
    <label className="tp-tile tp-tile-resume" data-on={value.resume || undefined}>
      <FileText className="tp-tile-icon" aria-hidden />
      <b>简历</b>
      <span className="tp-tile-drop">
        <Upload aria-hidden />
        <span>{value.resume || "上传 PDF、Word 或 Markdown"}</span>
      </span>
      <input
        type="file"
        className="tp-hidden-file"
        accept=".pdf,.docx,.md,.txt,.html"
        aria-label="上传简历"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const reason = file ? rejectReason(file) : undefined;
          set(
            file && !reason
              ? { resume: file.name, resumeFile: file }
              : { resume: "", resumeFile: undefined },
          );
          if (reason) window.alert(reason);
        }}
      />
    </label>
  );
}

function repositoryList(value: Materials, set: EditMaterials) {
  return value.repos.length > 0 ? (
    <ul className="tp-repos" aria-label="已添加的仓库">
      {value.repos.map((repo) => (
        <li key={repo}>
          <span>{repo.replace(/^https?:\/\/(www\.)?github\.com\//, "")}</span>
          <button
            type="button"
            aria-label={`去掉 ${repo}`}
            onClick={() => set({ repos: value.repos.filter((r) => r !== repo) })}
          >
            <X aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  ) : (
    <p>放几个你得意的仓库</p>
  );
}

function repositoryField(value: Materials, set: EditMaterials) {
  const addRepo = () => {
    const repo = value.repoDraft.trim();
    if (repo)
      set({
        repos: value.repos.includes(repo) ? value.repos : [...value.repos, repo],
        repoDraft: "",
      });
  };
  // 在 GitHub 里按回车：把这个仓库记下，接着可以贴下一个
  const onRepoKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || !value.repoDraft.trim() || e.nativeEvent.isComposing) return;
    e.preventDefault();
    addRepo();
  };
  return (
    <div className="tp-tile tp-tile-github" data-on={value.repos.length || undefined}>
      <GitHubIcon className="tp-tile-mark" aria-hidden />
      <GitHubIcon className="tp-tile-icon" aria-hidden />
      <b>GitHub</b>
      {repositoryList(value, set)}
      <span className="tp-tile-field">
        <input
          value={value.repoDraft}
          onChange={(e) => set({ repoDraft: e.target.value })}
          onKeyDown={onRepoKey}
          placeholder={value.repos.length ? "再贴一个仓库" : "贴仓库链接"}
          inputMode="url"
          aria-label="GitHub 仓库或主页链接"
        />
        {value.repoDraft.trim() && (
          <button type="button" aria-label="添加这个仓库" onClick={addRepo}>
            <Plus aria-hidden />
          </button>
        )}
      </span>
    </div>
  );
}

function portfolioLink(value: Materials, set: EditMaterials) {
  return (
    <label className="tp-tile tp-tile-link" data-on={value.link.trim() || undefined}>
      <Link2 className="tp-tile-icon" aria-hidden />
      <b>作品链接</b>
      <p>个人网站、作品集、文章</p>
      <span className="tp-tile-field">
        <input
          value={value.link}
          onChange={(e) => set({ link: e.target.value })}
          placeholder="https://"
          inputMode="url"
          aria-label="作品链接"
        />
      </span>
    </label>
  );
}

export function MaterialsForm({
  value,
  onChange,
}: {
  value: Materials;
  onChange: (next: Materials) => void;
}) {
  const set = (patch: Partial<Materials>) => onChange({ ...value, ...patch });
  return (
    <div className="tp-bento">
      {resumeField(value, set)}
      {repositoryField(value, set)}
      {portfolioLink(value, set)}
      <label className="tp-tile tp-tile-other" data-on={value.other.trim() || undefined}>
        <PenLine className="tp-tile-icon" aria-hidden />
        <b>其他</b>
        <textarea
          value={value.other}
          onChange={(e) => set({ other: e.target.value })}
          placeholder="得过的奖、正在做的事"
          rows={2}
          aria-label="其他"
        />
      </label>
    </div>
  );
}

/* ---------- 联系方式选填，直接存到本人账号，不经过 AI ---------- */

const KINDS = [
  {
    id: "wechat",
    api: "wechat_id",
    label: "微信",
    icon: MessageCircle,
    placeholder: "输入微信号",
    mode: "text",
  },
  {
    id: "phone",
    api: "phone",
    label: "手机号",
    icon: Phone,
    placeholder: "输入手机号",
    mode: "tel",
  },
  { id: "email", api: "email", label: "邮箱", icon: Mail, placeholder: "输入邮箱", mode: "email" },
] as const satisfies readonly {
  id: string;
  api: ContactKind;
  label: string;
  icon: unknown;
  placeholder: string;
  mode: string;
}[];

type Kind = (typeof KINDS)[number]["id"];

export type Contacts = Record<Kind, string>;

export const noContacts: Contacts = { wechat: "", phone: "", email: "" };

export type ContactQrFiles = { wechat: File | null; social: File | null };
export const noContactQrFiles: ContactQrFiles = { wechat: null, social: null };

const filled = (c: Contacts, kind: Kind) => !!c[kind].trim();

export const hasContact = (c: Contacts) => KINDS.some((k) => filled(c, k.id));

/** 填了但格式不对的第一项（给用户看的提示）；都没问题返回 null。没填的不算 */
export function contactProblem(c: Contacts): string | null {
  for (const k of KINDS) {
    if (!filled(c, k.id)) continue;
    const problem = checkContactValue(k.api, c[k.id].trim());
    if (problem) return `${k.label}：${problem}`;
  }
  return null;
}

/**
 * 存到本人的联系方式面板。只新增本人填写的渠道，默认好友可见。已保存的渠道沿用本人的原设置。
 * 返回没存成功的提示，全部成功返回空数组；这里只走联系方式接口，不会把联系方式交给 AI。
 */
export async function saveContacts(c: Contacts): Promise<string[]> {
  const problems: string[] = [];
  for (const k of KINDS) {
    const value = c[k.id].trim();
    if (!value) continue;
    try {
      await api(
        "/me/contacts",
        "POST",
        { kind: k.api, value, label: "", audience: "connected" },
        AbortSignal.timeout(15_000),
      );
    } catch (error) {
      problems.push(`${k.label}：${error instanceof Error ? error.message : "没存上"}`);
    }
  }
  return problems;
}

export async function saveContactQrFiles(files: ContactQrFiles, viewer: string): Promise<string[]> {
  const problems: string[] = [];
  for (const kind of ["wechat", "social"] as const) {
    const file = files[kind];
    if (!file) continue;
    try {
      await api(
        contactCodeWritePath(kind, viewer, "PUT"),
        "PUT",
        file,
        AbortSignal.timeout(15_000),
      );
    } catch (error) {
      problems.push(
        `${kind === "wechat" ? "微信二维码" : "社交媒体二维码"}：${error instanceof Error ? error.message : "没存上"}`,
      );
    }
  }
  return problems;
}

function contactChoices(value: Contacts, kind: Kind, setKind: (kind: Kind) => void) {
  return (
    <div className="tp-kinds" role="group" aria-label="联系方式类型">
      {KINDS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={kind === id}
          data-filled={filled(value, id) || undefined}
          onClick={() => setKind(id)}
        >
          <Icon aria-hidden />
          {label}
          {id === "wechat" && <small className="tp-kind-tip">建议</small>}
        </button>
      ))}
    </div>
  );
}

type EditQrFiles = (next: ContactQrFiles) => void;

function chooseQr(
  input: HTMLInputElement,
  id: keyof ContactQrFiles,
  qrFiles: ContactQrFiles,
  onQrFilesChange: EditQrFiles,
) {
  const file = input.files?.[0] ?? null;
  if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    window.alert("请选择 JPG、PNG 或 WebP 图片");
    input.value = "";
    return;
  }
  if (file && file.size > 1024 * 1024) {
    window.alert("图片不能超过 1MB");
    input.value = "";
    return;
  }
  onQrFilesChange({ ...qrFiles, [id]: file });
}

function qrFields(qrFiles: ContactQrFiles, onQrFilesChange: EditQrFiles) {
  return (
    <div className="tp-contact-qrs">
      {(
        [
          ["wechat", "微信二维码", "新图默认好友可见，会替换旧图"],
          ["social", "社交媒体二维码", "新图默认好友可见，会替换旧图"],
        ] as const
      ).map(([id, title, hint]) => (
        <label className="tp-contact-qr" key={id} data-on={qrFiles[id] ? "true" : undefined}>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label={`上传${title}`}
            onChange={(event) => chooseQr(event.target, id, qrFiles, onQrFilesChange)}
          />
          <span className="tp-contact-qr-icon">
            <Upload aria-hidden />
          </span>
          <b>{title}</b>
          <small>
            {qrFiles[id]?.name && (
              <>
                {qrFiles[id].name}
                <br />
              </>
            )}
            {hint}
          </small>
        </label>
      ))}
    </div>
  );
}

export function ContactForm({
  value,
  onChange,
  qrFiles,
  onQrFilesChange,
}: {
  value: Contacts;
  onChange: (next: Contacts) => void;
  qrFiles: ContactQrFiles;
  onQrFilesChange: (next: ContactQrFiles) => void;
}) {
  const [kind, setKind] = useState<Kind>("wechat");
  const current = KINDS.find((k) => k.id === kind)!;
  const problem = contactProblem(value);

  return (
    <div className="tp-contact">
      {contactChoices(value, kind, setKind)}
      <input
        key={kind}
        className="tp-field"
        value={value[kind]}
        onChange={(e) => onChange({ ...value, [kind]: e.target.value })}
        placeholder={current.placeholder}
        inputMode={current.mode}
        aria-label={current.placeholder}
        autoComplete="off"
      />
      {problem && (
        <p className="tp-contact-problem" role="alert">
          {problem}
        </p>
      )}
      {qrFields(qrFiles, onQrFilesChange)}
    </div>
  );
}
