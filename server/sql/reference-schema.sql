-- REFERENCE ONLY — the database workstream owns the real schema, partitioning and zone configs.
--
-- This file records the tables and columns the server code expects (src/repos/sql-repos.ts),
-- derived from the ER diagram in the project proposal. If the real schema differs (names,
-- types), either align it with this file or tell the server side so the repositories change.
--
-- Server-side expectations worth checking:
--   * IDs are INT8 with DEFAULT unique_rowid(); the server reads them back with RETURNING.
--   * Every customer-owned table has a `region` column ('west','midwest','south','northeast'),
--     which the server sets from the customer's State. It is meant to be the leading primary
--     key column so the tables can be PARTITION BY LIST (region).
--   * Lookups are by the ID alone (e.g. WHERE acct_nbr = $1), so each ID needs a UNIQUE index.
--   * app_users is new (not in the ER diagram): login table for the admin and user roles.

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
  security_code   STRING NOT NULL,      -- stored hashed, never plaintext
  activation_flag BOOL NOT NULL DEFAULT false,
  block_code1     STRING,
  block_code2     STRING,
  bill_addr_line1 STRING,
  bill_addr_line2 STRING,
  bill_addr_line3 STRING,
  PRIMARY KEY (region, acct_nbr, card_nbr),
  UNIQUE INDEX card_info_card_nbr_key (card_nbr)
);

CREATE TABLE IF NOT EXISTS app_users (
  username  STRING PRIMARY KEY,
  pw_hash   STRING NOT NULL,
  role      STRING NOT NULL CHECK (role IN ('admin', 'user')),
  cust_nbr  INT8 REFERENCES demo_info (cust_nbr),
  CHECK ((role = 'user') = (cust_nbr IS NOT NULL)),
  INDEX app_users_cust_nbr_idx (cust_nbr)
);
