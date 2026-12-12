"use client";

import { createContext } from "react";
import type { Attachment } from "./composer";

/** 访谈页里，对话中的组件（选择题、上传）通过它把答案交回去。 */
export const ChatContext = createContext<{
  /** 现在问到第几题 */
  turn: number;
  /** AI 正在回复，这时候不能答 */
  waiting: boolean;
  send: (text: string, files: Attachment[]) => void;
}>({ turn: 0, waiting: false, send: () => {} });
