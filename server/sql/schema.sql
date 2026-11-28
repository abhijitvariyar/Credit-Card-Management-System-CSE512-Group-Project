-- Tables the server expects, from the ER diagram in the proposal (snake_case).
-- The database workstream owns the real schema, partitioning and zone configs; this file is
-- the contract, and `npm run db:seed` also uses it for the local single-node cluster.
--
--   * `region` (west / midwest / south / northeast) is the first primary-key column of every
--     customer-owned table, so the tables can be PARTITION BY LIST (region).
--   * Lookups are by ID alone (WHERE acct_nbr = $1), so each ID has a UNIQUE index.
--   * app_users (not in the ER diagram) holds the logins. Passwords are plain text on purpose:
--     the app only runs on localhost.

CREATE TABLE IF NOT EXISTS demo_info (
  region          STRING NOT NULL CHECK (region IN ('west', 'midwest', 'south', 'northeast')),
  cust_nbr        INT8 NOT NULL DEFAULT unique_rowid(),
  first_name      STRING NOT NULL,
  middle_name     STRING,
  last_name       STRING NOT NULL,
  prim_phone_no   STRING NOT NULL,
  secon_phone_no  STRING,
  email           STRING NOT NULL,
  address_line1   STRING NOT NULL,
  address_line2   STRING,
  address_line3   STRING,
  city            STRING NOT NULL,
  state           STRING NOT NULL,
  country         STRING NOT NULL DEFAULT 'US',
  PRIMARY KEY (region, cust_nbr),
  UNIQUE INDEX demo_info_cust_nbr_key (cust_nbr)
);

CREATE TABLE IF NOT EXISTS product_info (
  prod_code      STRING PRIMARY KEY,
  prod_name      STRING NOT NULL,
  interest_rate  DECIMAL(5, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS account_info (
  region               STRING NOT NULL CHECK (region IN ('west', 'midwest', 'south', 'northeast')),
  acct_nbr             INT8 NOT NULL DEFAULT unique_rowid(),
  cust_nbr             INT8 NOT NULL REFERENCES demo_info (cust_nbr),
  date_created         TIMESTAMPTZ NOT NULL DEFAULT now(),
  date_modified        TIMESTAMPTZ NOT NULL DEFAULT now(),
  block_code1          STRING,
  block_code2          STRING,
  credit_limit         DECIMAL(12, 2) NOT NULL CHECK (credit_limit > 0),
  balance              DECIMAL(12, 2) NOT NULL DEFAULT 0,
  open_to_buy          DECIMAL(12, 2) NOT NULL,
  transfer_to_account  INT8,
  PRIMARY KEY (region, acct_nbr),
  UNIQUE INDEX account_info_acct_nbr_key (acct_nbr),
  INDEX account_info_cust_nbr_idx (cust_nbr)
);

CREATE TABLE IF NOT EXISTS card_info (
  region          STRING NOT NULL CHECK (region IN ('west', 'midwest', 'south', 'northeast')),
  acct_nbr        INT8 NOT NULL REFERENCES account_info (acct_nbr),
  card_nbr        STRING NOT NULL,
  embosser_name   STRING NOT NULL,
  prod_code       STRING NOT NULL REFERENCES product_info (prod_code),
  date_issued     TIMESTAMPTZ NOT NULL DEFAULT now(),
  date_expired    DATE NOT NULL,
  security_code   STRING NOT NULL,
  activation_flag BOOL NOT NULL DEFAULT false,
  block_code1     STRING,
  block_code2     STRING,
  bill_addr_line1 STRING,
  bill_addr_line2 STRING,
  bill_addr_line3 STRING,
  PRIMARY KEY (region, acct_nbr, card_nbr),
  UNIQUE INDEX card_info_card_nbr_key (card_nbr),
  INDEX card_info_acct_nbr_idx (acct_nbr)
);

-- ER diagram columns plus card_nbr, status, decline_reason and ts. A purchase is a debit
-- (debit_flag = true, adds to the balance); a payment is a credit. Declined purchases are kept
-- too, so balance = approved debits - approved credits for every account.
CREATE TABLE IF NOT EXISTS trans_info (
  region          STRING NOT NULL CHECK (region IN ('west', 'midwest', 'south', 'northeast')),
  acct_nbr        INT8 NOT NULL REFERENCES account_info (acct_nbr),
  transaction_id  INT8 NOT NULL DEFAULT unique_rowid(),
  dest_acct_nbr   INT8,           -- for transfers between accounts (not used yet)
  card_nbr        STRING,         -- the card used; NULL for payments
  trans_amt       DECIMAL(12, 2) NOT NULL CHECK (trans_amt > 0),
  dest_desc       STRING NOT NULL, -- merchant name, or "Payment"
  debit_flag      BOOL NOT NULL,
  status          STRING NOT NULL CHECK (status IN ('approved', 'declined')),
  decline_reason  STRING,
  ts              TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (region, acct_nbr, transaction_id),
  UNIQUE INDEX trans_info_transaction_id_key (transaction_id),
  INDEX trans_info_acct_nbr_ts_idx (acct_nbr, ts DESC)
);

-- Write acknowledgement log (server/src/ack.ts). Not partitioned: it is an operations table.
-- FULL = all nodes were up at commit; PARTIAL = some were down (nodes_down);
-- RECONCILED = a PARTIAL write after the cluster was whole again.
CREATE TABLE IF NOT EXISTS write_ack_log (
  ack_id         INT8 PRIMARY KEY DEFAULT unique_rowid(),
  ts             TIMESTAMPTZ NOT NULL,
  operation      STRING NOT NULL,     -- e.g. "purchase", "issue card"
  cust_nbr       INT8 NOT NULL,       -- whose data was written
  status         STRING NOT NULL CHECK (status IN ('FULL', 'PARTIAL', 'RECONCILED')),
  nodes_down     STRING,
  reconciled_at  TIMESTAMPTZ,
  INDEX write_ack_log_status_ts_idx (status, ts DESC)
);

CREATE TABLE IF NOT EXISTS app_users (
  username  STRING PRIMARY KEY,
  password  STRING NOT NULL,
  role      STRING NOT NULL CHECK (role IN ('admin', 'user')),
  cust_nbr  INT8 REFERENCES demo_info (cust_nbr),
  CHECK ((role = 'user') = (cust_nbr IS NOT NULL)),
  INDEX app_users_cust_nbr_idx (cust_nbr)
);
