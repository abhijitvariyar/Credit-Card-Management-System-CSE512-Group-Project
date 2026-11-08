-- Sample data for the local cluster (npm run db:seed).
-- Logins: admin / admin-password (bank staff) and ada / password123 (customer 1).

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
