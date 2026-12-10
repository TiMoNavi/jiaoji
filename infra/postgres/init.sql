-- 首次初始化数据库时执行（docker-entrypoint-initdb.d）。
-- 业务库 jiaoji 由 POSTGRES_DB 创建；扩展由 packages/db 的基线迁移创建。
-- Logto 使用单独的库，避免与业务表混在一起。
CREATE DATABASE logto;
