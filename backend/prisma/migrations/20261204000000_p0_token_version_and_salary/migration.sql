-- P0-3: server-side token revocation via per-user token version.
-- Every access + refresh token carries the user's tokenVersion at issue
-- time; a token whose version no longer matches the user row is rejected.
-- Logout and admin password reset bump the version, revoking all of the
-- user's tokens at once. Existing rows backfill to 0. Tokens issued before
-- this migration carry no version claim and are therefore rejected; users
-- simply log in again once after deploy.
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- P0-4: employee's own contracted base salary (monthly). Nullable on
-- purpose: payroll must refuse employees with no stored salary instead of
-- substituting a fake default. Existing rows keep NULL until HR records a
-- salary (AdminModule create-employee accepts baseSalary; a salary-update
-- endpoint for existing employees is a follow-up, see MANIFEST).
ALTER TABLE "User" ADD COLUMN "baseSalary" DECIMAL(12, 2);
