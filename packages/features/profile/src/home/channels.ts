import { useEffect, useState } from "react";
import type { ContactChannel } from "@jiaoji/schema";
import { contactsApi } from "@jiaoji/web-kit/lib/me";
import { notifyContactChange } from "@jiaoji/web-kit/contacts";
import { errorText } from "@jiaoji/api-client";

type Directory = { userId: string; items?: ContactChannel[]; error?: string };

export function useChannels(userId?: string) {
  const [result, setResult] = useState<Directory>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!userId) {
      setResult(undefined);
      return;
    }
    let current = true;
    contactsApi.list().then(
      (items) => {
        if (current) setResult({ userId, items });
      },
      (failure) => {
        if (current) setResult({ userId, error: errorText(failure) });
      },
    );
    return () => {
      current = false;
    };
  }, [userId, attempt]);
  const current = result?.userId === userId ? result : undefined;
  const retry = () => {
    setResult(undefined);
    setAttempt((n) => n + 1);
  };
  const onChange = (items: ContactChannel[]) => {
    notifyContactChange();
    setResult((previous) => (userId && previous?.userId === userId ? { userId, items } : previous));
  };
  return {
    userId,
    items: current?.items ?? [],
    loading: !current,
    error: current?.error,
    retry,
    onChange,
  };
}
