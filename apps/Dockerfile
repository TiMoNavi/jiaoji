# 后端的三个 Node 进程（api、gateway、worker）共用一个镜像，启动命令不同。
# 在仓库根目录构建：docker build -f apps/Dockerfile -t jiaoji-server .
FROM node:24-alpine
WORKDIR /app
RUN corepack enable

# 先装依赖，源码变了不用重装
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/gateway/package.json apps/gateway/
COPY apps/worker/package.json apps/worker/
COPY packages/db/package.json packages/db/
COPY packages/policy/package.json packages/policy/
COPY packages/schema/package.json packages/schema/
COPY packages/service-kit/package.json packages/service-kit/
RUN pnpm install --frozen-lockfile \
  --filter @jiaoji/api... --filter @jiaoji/gateway... --filter @jiaoji/worker...

COPY tsconfig.base.json ./
COPY apps/api apps/api
COPY apps/gateway apps/gateway
COPY apps/worker apps/worker
COPY packages/db packages/db
COPY packages/policy packages/policy
COPY packages/schema packages/schema
COPY packages/service-kit packages/service-kit
COPY skills skills

ENV NODE_ENV=production
USER node
WORKDIR /app/apps/api
# 直接用包里的 tsx，运行时不需要 pnpm 联网
CMD ["node_modules/.bin/tsx", "src/index.ts"]
