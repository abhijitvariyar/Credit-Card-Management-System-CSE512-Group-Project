-- 001: bring the multi-region cluster up to the trans_info / write_ack_log contract in
-- sql/schema.sql (added in "Added card transactions, logging, master login and cluster dashboard").
--
-- Why: the cluster's trans_info predates that commit (trans_time, is_fraud, UUID ids, no
-- card_nbr/status/decline_reason), and schema.sql's CREATE TABLE IF NOT EXISTS silently
-- skipped it. write_ack_log was never created. Symptoms: GET /customers/:id/transactions
-- fails with 42703 `column "ts" does not exist`; purchases, payments and every logged write fail.
--
-- Run ONCE as root (the `app` user can't ALTER), each statement on its own (no BEGIN/COMMIT):
--   cockroach sql --certs-dir=$HOME/AWS/certs --host=3.132.138.4:26257 -d bank \
--     -f server/sql/migrations/001_trans_info_and_ack_log.sql
--
-- cockroach sql -f stops at the first error. Every step except the rename is IF [NOT] EXISTS,
-- so if it stops partway, fix the cause and re-run (from step 3 if the rename already ran).
--
-- Kept on purpose (the code works with them, and changing them means rewriting ~26M rows):
--   * transaction_id stays UUID DEFAULT gen_random_uuid(); the API already treats it as a string.
--   * is_fraud stays (it has a default, so the server's INSERTs don't need it).
--   * dest_desc stays nullable; the server always fills it.
--   * No UNIQUE index on transaction_id: random UUIDs are unique already and the index would
--     be a 26M-row backfill nothing queries.
--   * The region partitions and zone configs are untouched.
--
-- Cost: everything is metadata-only except step 3's `status` column, which CockroachDB
-- backfills online (the table stays readable and writable while it runs).

-- 1. The table was created with schema_locked = true; unlock it for the changes below.
ALTER TABLE trans_info SET (schema_locked = false);

-- 2. trans_time -> ts (the index on it follows the rename). If this was already done, this
--    statement fails with "column trans_time does not exist"; re-run the file from step 3:
--      sed -n '/^-- 3\./,$p' <this file> | cockroach sql ... -d bank
ALTER TABLE trans_info RENAME COLUMN trans_time TO ts;
ALTER INDEX IF EXISTS trans_info@trans_info_acct_time_idx RENAME TO trans_info_acct_nbr_ts_idx;

-- 3. New columns. Existing rows are history that already moved balances, so they're 'approved'.
ALTER TABLE trans_info ADD COLUMN IF NOT EXISTS card_nbr STRING;
ALTER TABLE trans_info ADD COLUMN IF NOT EXISTS status STRING NOT NULL DEFAULT 'approved';
ALTER TABLE trans_info ADD CONSTRAINT IF NOT EXISTS check_status CHECK (status IN ('approved', 'declined'));
ALTER TABLE trans_info ADD COLUMN IF NOT EXISTS decline_reason STRING;
-- The server always sets status, so drop the default to match schema.sql.
ALTER TABLE trans_info ALTER COLUMN status DROP DEFAULT;

ALTER TABLE trans_info SET (schema_locked = true);

-- 4. card_info index from schema.sql (cards listed per account).
CREATE INDEX IF NOT EXISTS card_info_acct_nbr_idx ON card_info (acct_nbr);

-- 5. Write acknowledgement log (server/src/ack.ts). Not partitioned: it's an operations table.
CREATE TABLE IF NOT EXISTS write_ack_log (
  ack_id         INT8 PRIMARY KEY DEFAULT unique_rowid(),
  ts             TIMESTAMPTZ NOT NULL,
  operation      STRING NOT NULL,
  cust_nbr       INT8 NOT NULL,
  status         STRING NOT NULL CHECK (status IN ('FULL', 'PARTIAL', 'RECONCILED')),
  nodes_down     STRING,
  reconciled_at  TIMESTAMPTZ,
  INDEX write_ack_log_status_ts_idx (status, ts DESC)
);
-- `app` got its table grants when it was created (add_user.sh), so new tables need their own.
GRANT SELECT, INSERT, UPDATE ON TABLE write_ack_log TO app;
