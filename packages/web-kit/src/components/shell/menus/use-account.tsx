"use client";

import type { shellOptions } from "../state";
import { useState } from "react";

export function useShellAccount(options: ReturnType<typeof shellOptions>) {
  const { workspaceName, user } = options;
  // First and last word, whole characters; the avatar itself comes from the profile photo
  const workspace = workspaceName.trim() || "Workspace";
  const userName = user.name.trim();
  const words = userName.split(/\s+/).filter(Boolean);
  // An avatar that doesn't load falls back to the initials
  const [avatarFailed, setAvatarFailed] = useState<string | null>(null);
  const showAvatar = user.avatar && avatarFailed !== user.avatar;
  // Who is signed in, for the head of the account menu – the email made up from the name when none is given
  const email =
    user.email ??
    `${(words[0] ?? "you").toLowerCase().replace(/[^a-z0-9]/g, "") || "you"}@${workspace.toLowerCase().replace(/[^a-z0-9]/g, "") || "example"}.com`;
  return { workspace, userName, setAvatarFailed, showAvatar, email };
}
