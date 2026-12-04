-- Training REAL (G-03): complete TrainingCourse from the live columns and
-- add TrainingEnrollment. Draft only — NOT applied to any database.
--
-- Prerequisite order: run AFTER the unification migrations U-01...U-08.
-- U-08 (20261204131000_complete_stub_models) completes the TrainingCourse
-- stub from the live columns; every ADD here uses IF NOT EXISTS, so this
-- migration also applies cleanly on a DB where U-08 already ran — or on a
-- DB where it never ran.
--
-- Live TrainingCourse today (verified 2026-12-04): id, title, description,
-- progress, durationDays, createdAt, updatedAt; 0 rows. No data is at stake.
--
-- The live `progress` column is per-COURSE progress, which is meaningless:
-- progress belongs to an enrollment, not to a course. The table has 0 rows,
-- so dropping it loses no data — but it is still owner-gated (D-23 in the
-- unification plan). The DROP is commented out below; uncomment it only
-- after the owner approves.

-- 1. Complete TrainingCourse from the live columns (no-ops if U-08 ran).
ALTER TABLE "TrainingCourse" ADD COLUMN IF NOT EXISTS "title" TEXT NOT NULL DEFAULT '';
ALTER TABLE "TrainingCourse" ADD COLUMN IF NOT EXISTS "description" TEXT;
ALTER TABLE "TrainingCourse" ADD COLUMN IF NOT EXISTS "durationDays" INTEGER NOT NULL DEFAULT 7;
ALTER TABLE "TrainingCourse" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- 2. New columns (no live equivalent).
ALTER TABLE "TrainingCourse" ADD COLUMN IF NOT EXISTS "category" TEXT;
ALTER TABLE "TrainingCourse" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "TrainingCourse" ADD COLUMN IF NOT EXISTS "isMandatory" BOOLEAN NOT NULL DEFAULT false;

-- Drop the scaffolding defaults (columns stay NOT NULL; Prisma supplies values).
ALTER TABLE "TrainingCourse" ALTER COLUMN "title" DROP DEFAULT;
ALTER TABLE "TrainingCourse" ALTER COLUMN "durationDays" DROP DEFAULT;
ALTER TABLE "TrainingCourse" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- 3. Owner-gated: drop the meaningless per-course `progress` column (D-23).
-- ALTER TABLE "TrainingCourse" DROP COLUMN IF EXISTS "progress";

-- 4. Enrollment status enum + table.
DO $$ BEGIN
  CREATE TYPE "TrainingEnrollmentStatus" AS ENUM ('enrolled', 'in_progress', 'completed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "TrainingEnrollment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "courseId" TEXT NOT NULL,
  "status" "TrainingEnrollmentStatus" NOT NULL DEFAULT 'enrolled',
  "progress" INTEGER NOT NULL DEFAULT 0,
  "completedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "TrainingEnrollment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TrainingEnrollment_userId_courseId_key"
  ON "TrainingEnrollment"("userId", "courseId");
CREATE INDEX IF NOT EXISTS "TrainingEnrollment_userId_idx"
  ON "TrainingEnrollment"("userId");
CREATE INDEX IF NOT EXISTS "TrainingEnrollment_courseId_idx"
  ON "TrainingEnrollment"("courseId");

DO $$ BEGIN
  ALTER TABLE "TrainingEnrollment"
    ADD CONSTRAINT "TrainingEnrollment_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "TrainingEnrollment"
    ADD CONSTRAINT "TrainingEnrollment_courseId_fkey"
    FOREIGN KEY ("courseId") REFERENCES "TrainingCourse"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Progress is a percentage: 0..100, enforced at the DB level too
-- (the service validates it as well — belt and braces).
DO $$ BEGIN
  ALTER TABLE "TrainingEnrollment"
    ADD CONSTRAINT "TrainingEnrollment_progress_range"
    CHECK ("progress" >= 0 AND "progress" <= 100);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
