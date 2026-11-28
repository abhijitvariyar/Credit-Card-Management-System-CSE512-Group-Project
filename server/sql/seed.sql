-- Sample data for the local cluster (npm run db:seed).
-- Logins: admin / admin-password (bank staff) and ada / password123 (customer 1).

INSERT INTO product_info (prod_code, prod_name, interest_rate) VALUES
  ('CLASSIC', 'Classic',        19.99),
  ('GOLD',    'Gold Rewards',   22.49),
  ('PLAT',    'Platinum',       24.99);

INSERT INTO demo_info (region, cust_nbr, first_name, last_name, prim_phone_no, email, address_line1, city, state) VALUES
  ('west',      1, 'Ada',       'Lovelace', '+1 555 010 1000', 'ada.lovelace@example.com',      '100 Main St', 'Tempe',        'AZ'),
  ('northeast', 2, 'Grace',     'Hopper',   '+1 555 010 1001', 'grace.hopper@example.com',      '101 Main St', 'New York',     'NY'),
  ('midwest',   3, 'Alan',      'Turing',   '+1 555 010 1002', 'alan.turing@example.com',       '102 Main St', 'Chicago',      'IL'),
  ('south',     4, 'Katherine', 'Johnson',  '+1 555 010 1003', 'katherine.johnson@example.com', '103 Main St', 'Hampton',      'VA'),
  ('south',     5, 'Edsger',    'Dijkstra', '+1 555 010 1004', 'edsger.dijkstra@example.com',   '104 Main St', 'Austin',       'TX'),
  ('northeast', 6, 'Barbara',   'Liskov',   '+1 555 010 1005', 'barbara.liskov@example.com',    '105 Main St', 'Boston',       'MA'),
  ('west',      7, 'Donald',    'Knuth',    '+1 555 010 1006', 'donald.knuth@example.com',      '106 Main St', 'Palo Alto',    'CA'),
  ('midwest',   8, 'Frances',   'Allen',    '+1 555 010 1007', 'frances.allen@example.com',     '107 Main St', 'Minneapolis',  'MN'),
  ('west',      9, 'John',      'Backus',   '+1 555 010 1008', 'john.backus@example.com',       '108 Main St', 'Seattle',      'WA'),
  ('west',     10, 'Margaret',  'Hamilton', '+1 555 010 1009', 'margaret.hamilton@example.com', '109 Main St', 'Denver',       'CO'),
  ('northeast',11, 'Leslie',    'Lamport',  '+1 555 010 1010', 'leslie.lamport@example.com',    '110 Main St', 'Philadelphia', 'PA'),
  ('south',    12, 'Radia',     'Perlman',  '+1 555 010 1011', 'radia.perlman@example.com',     '111 Main St', 'Atlanta',      'GA');

-- open_to_buy = credit_limit - balance
INSERT INTO account_info (region, acct_nbr, cust_nbr, credit_limit, balance, open_to_buy, block_code1) VALUES
  ('west',      1001,  1,  2000.00,  250.00,  1750.00, NULL),
  ('west',      1002,  1,  5000.00,    0.00,  5000.00, NULL),
  ('northeast', 1003,  2,  3750.00,  375.00,  3375.00, NULL),
  ('midwest',   1004,  3,  5500.00, 1100.00,  4400.00, NULL),
  ('south',     1005,  5,  9000.00, 3600.00,  5400.00, 'F'),
  ('northeast', 1006,  6, 10750.00,    0.00, 10750.00, NULL),
  ('west',      1007,  7, 12500.00, 1250.00, 11250.00, NULL),
  ('west',      1008,  7, 15500.00,    0.00, 15500.00, NULL),
  ('west',      1009,  9, 16000.00, 4800.00, 11200.00, NULL),
  ('west',      1010, 10,  2750.00, 1100.00,  1650.00, NULL),
  ('west',      1011, 10,  5750.00,    0.00,  5750.00, NULL),
  ('northeast', 1012, 11,  4500.00,    0.00,  4500.00, NULL);

INSERT INTO app_users (username, password, role, cust_nbr) VALUES
  ('admin', 'admin-password', 'admin', NULL),
  ('ada',   'password123',    'user',  1);

-- Card numbers pass the Luhn check. A blocked card has a reason code (L lost, S stolen, F fraud).
INSERT INTO card_info (region, acct_nbr, card_nbr, embosser_name, prod_code, date_expired, security_code,
                       activation_flag, block_code1, bill_addr_line1) VALUES
  ('west',      1001, '4000000000001000', 'ADA LOVELACE',  'GOLD',    '2029-11-30', '123', true,  NULL, '100 Main St'),
  ('west',      1002, '4000000000002008', 'ADA LOVELACE',  'CLASSIC', '2029-11-30', '456', false, NULL, '100 Main St'),
  ('northeast', 1003, '4000000000003006', 'GRACE HOPPER',  'PLAT',    '2029-11-30', '789', true,  'L',  '101 Main St'),
  ('midwest',   1004, '4000000000004004', 'ALAN TURING',   'CLASSIC', '2029-11-30', '321', true,  NULL, '102 Main St'),
  ('west',      1007, '4000000000005001', 'DONALD KNUTH',  'GOLD',    '2029-11-30', '654', true,  NULL, '106 Main St');

-- History that adds up to each account's balance (approved debits - approved credits).
INSERT INTO trans_info (region, acct_nbr, card_nbr, trans_amt, dest_desc, debit_flag, status, decline_reason) VALUES
  ('west',      1001, '4000000000001000',  200.00, 'Grocery Mart',    true, 'approved', NULL),
  ('west',      1001, '4000000000001000',   50.00, 'Coffee House',    true, 'approved', NULL),
  ('west',      1002, '4000000000002008',   20.00, 'Book Store',      true, 'declined', 'Card not activated'),
  ('northeast', 1003, NULL,                375.00, 'Opening balance', true, 'approved', NULL),
  ('midwest',   1004, '4000000000004004', 1100.00, 'Airline Tickets', true, 'approved', NULL),
  ('south',     1005, NULL,               3600.00, 'Opening balance', true, 'approved', NULL),
  ('west',      1007, '4000000000005001', 1250.00, 'Electronics',     true, 'approved', NULL),
  ('west',      1009, NULL,               4800.00, 'Opening balance', true, 'approved', NULL),
  ('west',      1010, NULL,               1100.00, 'Opening balance', true, 'approved', NULL);
