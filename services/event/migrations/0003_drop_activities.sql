-- 2026-12-24：两张表归 activity 服务。同库部署时它的迁移已经先搬走；
-- 这里只清掉新库里由 0001 建的空表。还有数据就停下，不静默删除。
DO $migration$
DECLARE
  remaining bigint;
BEGIN
IF to_regclass('event.activities') IS NOT NULL THEN
  EXECUTE 'SELECT count(*) FROM event.activities' INTO remaining;
  IF remaining > 0 THEN
    RAISE EXCEPTION 'event.activities 里还有 % 条数据，先搬到 activity 库（见 docs/design/15-extending.md）', remaining;
  END IF;
  DROP TABLE "event"."activity_actions";
  DROP TABLE "event"."activities";
END IF;
END
$migration$;
