import type { createMaterialRedactor } from "../files";
import type { materials, media } from "../db";

export type Redactor = ReturnType<typeof createMaterialRedactor>;

export type MaterialPage = { page?: number; text: string };

export type ParsedMaterial = {
  pages: MaterialPage[];
  image: typeof media.$inferInsert | undefined;
  details: Partial<typeof materials.$inferInsert>;
};
