-- =============================================================================
-- P0-5 (real migration): unique constraint on AttendanceRecord(userId, date)
-- to prevent concurrent duplicate check-ins for the same user on the same
-- calendar day. This replaces the previous ARTIFACT ONLY draft of this file,
-- which was never applied to any database.
--
-- Preflight: the migration fails fast if duplicate (userId, date) rows
-- already exist, instead of failing on index creation with a confusing
-- error. De-duplicate live rows before applying if it raises.
-- =============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "AttendanceRecord"
    GROUP BY "userId", "date"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Cannot create AttendanceRecord_userId_date_key: duplicate attendance rows exist for the same user and date';
  END IF;
END $$;

ALTER TABLE "AttendanceRecord"
ADD CONSTRAINT "AttendanceRecord_userId_date_key"
UNIQUE ("userId", "date");
