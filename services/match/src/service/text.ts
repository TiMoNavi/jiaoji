export const clip = (text: string, n: number) => {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat;
};
