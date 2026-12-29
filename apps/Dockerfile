# 一个服务一个镜像：只装这个服务和它依赖的包。core、网关、worker 用同一份配方。
# 在仓库根目录构建，例如：
#   docker build -f apps/Dockerfile --build-arg APP=@jiaoji/match --build-arg APP_DIR=services/match \
#     --build-arg APP_ENTRY=src/main.ts -t jiaoji-match .
FROM node:24-alpine AS base
WORKDIR /app
RUN corepack enable

# 按依赖关系裁出这个服务需要的那部分仓库
FROM base AS prune
ARG APP=@jiaoji/api
RUN apk add --no-cache libc6-compat
COPY . .
RUN npx --yes turbo@2 prune "$APP" --docker
# 服务裁剪后只留下各自需要的索引，不能依赖开发机的生成物。
RUN node scripts/extensions/generate.mjs --docker
# 独立起草在运行时读取这两份说明。它们位于工作包之外，turbo 不会自动带上。
RUN if [ "$APP" = "@jiaoji/agent" ]; then \
      set -e; \
      for skill in jiaoji-application-writer jiaoji-story-editor; do \
        mkdir -p "out/full/skills/$skill"; \
        cp "skills/$skill/SKILL.md" "out/full/skills/$skill/"; \
      done; \
    fi

FROM base
ARG APP=@jiaoji/api
# 先装依赖，源码变了不用重装
COPY --from=prune /app/out/json/ ./
RUN pnpm install --frozen-lockfile --filter "$APP..."
COPY --from=prune /app/out/full/ ./
COPY tsconfig.base.json ./

ARG APP_DIR=apps/api
ARG APP_ENTRY=src/index.ts
ENV NODE_ENV=production APP_ENTRY=$APP_ENTRY
USER node
WORKDIR /app/$APP_DIR
# 直接用包里的 tsx，运行时不需要 pnpm 联网
CMD ["sh", "-c", "exec node_modules/.bin/tsx \"$APP_ENTRY\""]
