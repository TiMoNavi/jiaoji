#!/bin/sh
# 生成 infra/.env：复制 .env.example，并为 LibreChat 填入随机的本地开发密钥。已存在则不覆盖。
set -eu
cd "$(dirname "$0")"
if [ -f .env ]; then echo "infra/.env 已存在，未修改"; exit 0; fi
cp .env.example .env
hex() { openssl rand -hex "$1"; }
sed -i.bak \
  -e "s/^LIBRECHAT_CREDS_KEY=.*/LIBRECHAT_CREDS_KEY=$(hex 32)/" \
  -e "s/^LIBRECHAT_CREDS_IV=.*/LIBRECHAT_CREDS_IV=$(hex 16)/" \
  -e "s/^LIBRECHAT_JWT_SECRET=.*/LIBRECHAT_JWT_SECRET=$(hex 32)/" \
  -e "s/^LIBRECHAT_JWT_REFRESH_SECRET=.*/LIBRECHAT_JWT_REFRESH_SECRET=$(hex 32)/" \
  .env
rm -f .env.bak
echo "已生成 infra/.env"
