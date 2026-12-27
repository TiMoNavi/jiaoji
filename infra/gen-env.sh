#!/bin/sh
# 生成 infra/.env：复制 .env.example，并为所有留空的密钥填入随机的本地开发值。已存在则不覆盖。
set -eu
cd "$(dirname "$0")"
hex() { openssl rand -hex "$1"; }
services="IDENTITY EVENT ACTIVITY MATERIAL CONTACT PROFILE AGENT ASSISTANT FILE ROSTER ONBOARDING SIGNUP NOTIFY MATCH"
callers="API $services SHARE"
# 内部接口的哈希清单总是按当前密钥重算
# 追加之前保证文件以换行结尾
newline() { [ -z "$(tail -c1 .env)" ] || echo >> .env; }
hash_callers() {
  list=""
  for name in $callers; do
    secret=$(grep "^SERVICE_TOKEN_$name=" .env | cut -d= -f2- | tr -d '\r')
    hash=$(printf '%s' "$secret" | openssl dgst -sha256 | awk '{print $NF}')
    list="$list${list:+,}$(echo "$name" | tr 'A-Z' 'a-z'):$hash"
  done
  sed -i.bak "/^INTERNAL_CALLER_HASHES=/d" .env && rm -f .env.bak
  newline
  printf 'INTERNAL_CALLER_HASHES=%s\n' "$list" >> .env
}
if [ -f .env ]; then
  # 已有的值一律不动，只补缺的服务密钥和数据库密码
  add() {
    grep -q "^$1=." .env && return 0
    sed -i.bak "/^$1=$/d" .env && rm -f .env.bak
    newline
    printf '%s=%s\n' "$1" "$2" >> .env
    echo "infra/.env 补上了 $1"
  }
  for name in $callers; do add "SERVICE_TOKEN_$name" "$(hex 32)"; done
  for name in $services; do add "DB_PASSWORD_$name" "$(hex 16)"; done
  hash_callers
  exit 0
fi
pg=$(hex 16)
set --
for name in $services; do set -- "$@" -e "s/^DB_PASSWORD_$name=.*/DB_PASSWORD_$name=$(hex 16)/"; done
for name in $callers; do set -- "$@" -e "s/^SERVICE_TOKEN_$name=.*/SERVICE_TOKEN_$name=$(hex 32)/"; done
sed "$@" \
  -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$pg/" \
  -e "s/__POSTGRES_PASSWORD__/$pg/" \
  -e "s/^CONTACT_ENCRYPTION_KEY=.*/CONTACT_ENCRYPTION_KEY=$(hex 32)/" \
  -e "s/^S3_SECRET_ACCESS_KEY=.*/S3_SECRET_ACCESS_KEY=$(hex 24)/" \
  -e "s/^LIBRECHAT_CREDS_KEY=.*/LIBRECHAT_CREDS_KEY=$(hex 32)/" \
  -e "s/^LIBRECHAT_CREDS_IV=.*/LIBRECHAT_CREDS_IV=$(hex 16)/" \
  -e "s/^LIBRECHAT_JWT_SECRET=.*/LIBRECHAT_JWT_SECRET=$(hex 32)/" \
  -e "s/^LIBRECHAT_JWT_REFRESH_SECRET=.*/LIBRECHAT_JWT_REFRESH_SECRET=$(hex 32)/" \
  -e "s/^MATERIAL_PARSER_TOKEN=.*/MATERIAL_PARSER_TOKEN=$(hex 24)/" \
  -e "s/^MATERIAL_REDACTION_KEY=.*/MATERIAL_REDACTION_KEY=$(hex 32)/" \
  -e "s/^IDENTITY_HASH_KEY=.*/IDENTITY_HASH_KEY=$(hex 32)/" \
  .env.example > .env
hash_callers
echo "已生成 infra/.env（DEEPSEEK_API_KEY 需要自己填）"
