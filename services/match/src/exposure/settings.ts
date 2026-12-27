import { DEFAULT_EXPOSURE, type ExposureConfig } from "../exposure";

export function exposureSettings(env: Record<string, string | undefined>): ExposureConfig {
  function threshold(key: string, fallback: number) {
    const raw = env[key]?.trim();
    if (!raw) return fallback;
    if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)))
      throw new Error(`${key} 必须是正整数`);
    return Number(raw);
  }
  return {
    ...DEFAULT_EXPOSURE,
    pendingRequestCap: threshold("MATCH_PENDING_WITH_MESSAGE", DEFAULT_EXPOSURE.pendingRequestCap),
    pendingWithoutMessageCap: threshold(
      "MATCH_PENDING_WITHOUT_MESSAGE",
      DEFAULT_EXPOSURE.pendingWithoutMessageCap ?? 20,
    ),
  };
}
