#!/bin/sh
# 构建 lab-api 镜像。需要一份已经 pnpm install 过的、Linux 上的仓库副本：sh tools/eval-event/lab/build.sh <仓库副本>
# 只打包运行需要的目录，去掉前端和开发工具的依赖，镜像约几百 MB。
set -e
SRC=${1:?用法：build.sh <已 pnpm install 的仓库副本>}
CTX=$(mktemp -d)
mkdir -p "$CTX/apps" "$CTX/services" "$CTX/tools"
cp "$SRC/package.json" "$SRC/pnpm-workspace.yaml" "$SRC/tsconfig.base.json" "$CTX/"
rsync -a --exclude 'node_modules/.cache' --exclude '.next' "$SRC/apps/api" "$CTX/apps/"
rsync -a "$SRC/services/" "$CTX/services/"
rsync -a "$SRC/packages" "$SRC/mocks" "$SRC/skills" "$CTX/"
rsync -a --exclude '.runs' --exclude '.local' "$SRC/tools/eval-event" "$CTX/tools/"
rsync -a \
  --exclude '.pnpm/next@*' --exclude '.pnpm/@next+*' --exclude '.pnpm/@img+*' --exclude '.pnpm/sharp@*' \
  --exclude '.pnpm/typescript@*' --exclude '.pnpm/@typescript-eslint+*' --exclude '.pnpm/eslint*' \
  --exclude '.pnpm/@eslint*' --exclude '.pnpm/turbo*' --exclude '.pnpm/vitest@*' --exclude '.pnpm/vite@*' \
  --exclude '.pnpm/@vitest+*' --exclude '.pnpm/rollup@*' --exclude '.pnpm/@rollup+*' --exclude '.pnpm/@swc+*' \
  --exclude '.pnpm/lightningcss*' --exclude '.pnpm/tailwindcss*' --exclude '.pnpm/@tailwindcss+*' \
  --exclude '.pnpm/prettier@*' --exclude '.pnpm/@babel+*' --exclude '.pnpm/react-dom@*' --exclude '.pnpm/@electric-sql+*' \
  --exclude '.pnpm/@playwright*' --exclude '.pnpm/playwright*' --exclude '.pnpm/lucide-react*' \
  "$SRC/node_modules" "$CTX/"
cat > "$CTX/Dockerfile" <<'DOCKER'
FROM node:24-alpine
WORKDIR /app
COPY . /app
DOCKER
du -sh "$CTX"
docker build -t jiaoji-event-lab-api:dev "$CTX"
rm -rf "$CTX"
