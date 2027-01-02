"use client";

import { useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Plus, X } from "lucide-react";

function useKeywordInput(onAdd: (words: string[]) => void) {
  const [draft, setDraft] = useState("");

  const add = () => {
    // 空格、逗号、顿号都能分开几个词
    const words = draft
      .split(/[,，、;；\s]+/)
      .map((w) => w.trim().slice(0, 16))
      .filter(Boolean);
    if (words.length) onAdd(words);
    setDraft("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    add();
  };
  return { draft, setDraft, add, onKeyDown };
}

function selectedWords(picked: string[], onRemove: (word: string) => void) {
  return (
    <ul className="tp-picked" aria-label="已经选了">
      <AnimatePresence initial={false} mode="popLayout">
        {picked.map((word) => (
          <motion.li
            key={word}
            layout
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
          >
            {word}
            <button type="button" aria-label={`去掉 ${word}`} onClick={() => onRemove(word)}>
              <X aria-hidden />
            </button>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

/** 词云下面：自己写关键词（一次可以写好几个），并列出已经选了哪些。 */
export function KeywordAdder({
  picked,
  onAdd,
  onRemove,
  placeholder,
}: {
  picked: string[];
  onAdd: (words: string[]) => void;
  onRemove: (word: string) => void;
  placeholder: string;
}) {
  const { draft, setDraft, add, onKeyDown } = useKeywordInput(onAdd);
  return (
    <div className="tp-adder">
      {selectedWords(picked, onRemove)}
      <span className="tp-adder-field">
        <Plus aria-hidden />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          aria-label={placeholder}
          enterKeyHint="done"
        />
        {draft.trim() && (
          <button type="button" onClick={add}>
            添加
          </button>
        )}
      </span>
    </div>
  );
}
