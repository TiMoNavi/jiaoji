#!/bin/sh
# 生成 infra/.env：复制 .env.example，并为所有留空的密钥填入随机的本地开发值。已存在则不覆盖。
set -eu
cd "$(dirname "$0")"
if [ -f .env ]; then echo "infra/.env 已存在，未修改"; exit 0; fi
hex() { openssl rand -hex "$1"; }
pg=$(hex 16)
sed \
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
  -e "s/^INTERNAL_SERVICE_TOKEN=.*/INTERNAL_SERVICE_TOKEN=$(hex 32)/" \
  .env.example > .env
echo "已生成 infra/.env（DEEPSEEK_API_KEY 需要自己填）"
