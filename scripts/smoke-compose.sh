#!/bin/sh
# 把整套容器真的启动一遍（CI 的 images 任务里用）：缺配置、迁移或账号权限不对、
# 服务间密钥对不上，在这里就会暴露。不登录、不调模型。
set -eu
cd "$(dirname "$0")/.."
compose="docker compose -f infra/compose.yaml --env-file infra/.env --profile app"
# 只覆盖本次子进程的环境，禁止写回配置文件。
set_env() {
  export "$1=$2"
}
# 只为让进程能起来的假值
set_env DEEPSEEK_API_KEY smoke-not-a-key
set_env LOGTO_ISSUER http://localhost:3001/oidc
set_env LOGTO_CLIENT_ID smoke
set_env LOGTO_CLIENT_SECRET smoke-not-a-secret
set_env LIBRECHAT_API_KEY smoke-not-a-key
set_env LIBRECHAT_ECHO_AGENT_ID smoke-agent
set_env MCP_SERVICE_KEY smoke-not-a-key-0123456789abcdef0123456789abcdef
set_env EVENT_RELAY_ENABLED 1
set_env EVENT_CONSUMERS_ENABLED 1

if ! $compose up -d --wait --wait-timeout 420; then
  $compose ps -a
  # 失败只输出状态和服务名，避免把运行环境写到构建日志。
  exit 1
fi

gateway="http://127.0.0.1:${GATEWAY_PORT:-4200}"
id=00000000-0000-4000-8000-000000000000
failed=0
# 带一个无效会话：每个服务都要向账号服务认人。内部密钥不对会是 500
for path in \
  /api/health \
  /api/account/me \
  "/api/events/$id" \
  "/api/events/$id/activities" \
  "/api/events/$id/roster" \
  "/api/events/$id/notifications" \
  /api/me/onboarding \
  "/api/reports/events/$id" \
  /api/materials \
  /api/contacts/inbox \
  "/api/conversations/$id/stream" \
  "/api/assistants/events/$id" \
  /api/me/profile/draft \
  "/api/match/people/$id"; do
  status=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -H 'Cookie: jiaoji_session=smoke' "$gateway$path")
  echo "$status $path"
  expected=401
  if [ "$path" = "/api/health" ]; then expected=200; fi
  if [ "$status" != "$expected" ]; then failed=1; fi
done
restarted=$($compose ps -a --format '{{.Service}} {{.State}}' | grep -E 'restarting|dead' || true)
if [ -n "$restarted" ] || [ "$failed" = 1 ]; then
  echo "$restarted"
  # 失败只输出状态和服务名，避免把运行环境写到构建日志。
  exit 1
fi
