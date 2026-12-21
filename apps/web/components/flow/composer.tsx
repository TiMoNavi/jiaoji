"use client";

import { useCallback, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FileText, Link2, Mic, X } from "lucide-react";
import { ChatComposer } from "@/components/aui/chat-composer-clean";
import { startDictation } from "./speech";
import { hideContacts } from "./store";
import { Viewer } from "./viewer";

export type Attachment = {
  id: number;
  kind: "link" | "image" | "file";
  name: string;
  url?: string;
  /** 真文件：发送时由画像对话上传到资料服务 */ file?: File;
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string, files: Attachment[]) => void;
  placeholder: string;
  busy?: boolean;
};

/** 对话输入框：文字、语音，加号里能传链接、图片和简历。原型只在本机显示，不会上传。 */
export function Composer({ value, onChange, onSend, placeholder, busy }: Props) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [linking, setLinking] = useState(false);
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const photos = useRef<HTMLInputElement>(null);
  const docs = useRef<HTMLInputElement>(null);
  const next = useRef(0);

  const listen = useCallback((onText: (text: string) => void) => {
    setNote("");
    const stop = startDictation(onText, setNote);
    return () => {
      stop();
      setNote("");
    };
  }, []);

  const attach = (id: string) => {
    if (id === "photo") photos.current?.click();
    if (id === "resume") docs.current?.click();
    if (id === "link") setLinking(true);
  };

  const addFiles = (kind: "image" | "file") => (e: ChangeEvent<HTMLInputElement>) => {
    const added = Array.from(e.target.files ?? []).map((f) => ({
      id: ++next.current,
      kind,
      name: f.name,
      file: f,
      url: kind === "image" ? URL.createObjectURL(f) : undefined,
    }));
    setFiles((list) => [...list, ...added].slice(0, 6));
    e.target.value = "";
  };

  const addLink = () => {
    const url = hideContacts(link.trim());
    if (url)
      setFiles((list) =>
        list.some((f) => f.name === url)
          ? list
          : [...list, { id: ++next.current, kind: "link" as const, name: url }].slice(0, 6),
      );
    setLink("");
    setLinking(false);
  };

  const onLinkKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      addLink();
    }
    if (e.key === "Escape") setLinking(false);
  };

  const header = (files.length > 0 || linking || note) && (
    <div className="tp-attach">
      {files.length > 0 && (
        <ul className="tp-files" aria-label="要发送的附件">
          <AnimatePresence initial={false}>
            {files.map((f) => (
              <motion.li
                key={f.id}
                data-kind={f.kind}
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.7 }}
              >
                <FileThumb file={f} />
                <button
                  type="button"
                  aria-label={`去掉 ${f.name}`}
                  onClick={() => setFiles((list) => list.filter((x) => x.id !== f.id))}
                >
                  <X aria-hidden />
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {linking && (
        <span className="tp-linkbar">
          <Link2 aria-hidden />
          <input
            autoFocus
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={onLinkKey}
            placeholder="贴一个链接：GitHub、作品集、文章…"
            inputMode="url"
            aria-label="链接地址"
          />
          <button type="button" onClick={addLink}>
            {link.trim() ? "添加" : "取消"}
          </button>
        </span>
      )}
      {note && (
        <p className="tp-note" role="status">
          <Mic aria-hidden />
          {note}
        </p>
      )}
    </div>
  );

  return (
    <div className="tp-composer">
      <ChatComposer
        placeholder={placeholder}
        tray={false}
        value={value}
        onValueChange={onChange}
        header={header || undefined}
        allowEmpty={files.length > 0}
        sendDisabled={busy}
        dictate={listen}
        onAttach={attach}
        onSend={(text) => {
          onSend(text, files);
          setFiles([]);
        }}
      />
      <input
        ref={photos}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        aria-label="选择图片"
        className="tp-hidden-file"
        tabIndex={-1}
        aria-hidden
        onChange={addFiles("image")}
      />
      <input
        ref={docs}
        type="file"
        accept=".pdf,.docx,.pptx,.xlsx,.md,.txt,.html"
        aria-label="选择文件"
        className="tp-hidden-file"
        tabIndex={-1}
        aria-hidden
        onChange={addFiles("file")}
      />
    </div>
  );
}

export function FileThumb({ file }: { file: Attachment }) {
  const [open, setOpen] = useState(false);
  if (file.kind === "image" && file.url)
    return (
      <>
        <button
          type="button"
          className="tp-thumb"
          aria-label={`查看 ${file.name}`}
          onClick={() => setOpen(true)}
        >
          {/* åç imgï¼本机临时预览 */}
          <img src={file.url} alt="" />
        </button>
        {open && (
          <Viewer
            pictures={[{ url: file.url, name: file.name }]}
            index={0}
            onIndex={() => {}}
            onClose={() => setOpen(false)}
          />
        )}
      </>
    );
  const Icon = file.kind === "link" ? Link2 : FileText;
  return (
    <span>
      <Icon aria-hidden />
      <em>{file.name.replace(/^https?:\/\/(www\.)?/, "")}</em>
    </span>
  );
}
