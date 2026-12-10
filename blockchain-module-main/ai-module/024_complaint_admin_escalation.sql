-- ============================================================
-- NEXUS ERP — Migration 024
-- complaints.escalated_to_admin_at: set when a Customer Representative
-- clicks "Escalate to Admin". From then on the ticket's reminders go to
-- admins as well as reps (critical tickets always remind both).
-- Idempotent — safe to re-run on every startup.
-- ============================================================

ALTER TABLE complaints ADD COLUMN IF NOT EXISTS escalated_to_admin_at TIMESTAMPTZ;
