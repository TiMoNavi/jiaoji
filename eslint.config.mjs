// 根 ESLint 配置（flat config）。各应用需要框架专属规则时（例如 Next.js），在这里按目录追加。
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "references/**",
      "**/src/generated/extensions/**",
      ".claude/**",
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/.next-release/**",
      "**/.next-avatar-release/**",
      "**/.turbo/**",
      "**/coverage/**",
      "**/next-env.d.ts",
      "packages/db/migrations/**",
      "packages/db/changes/**",
      "services/*/migrations/**",
      "packages/schema/generated/**",
      "apps/parser/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      "no-console": ["warn", { allow: ["warn", "error", "info"] }],
    },
  },
);
