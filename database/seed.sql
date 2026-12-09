
BEGIN;


INSERT INTO users (email, password_hash, wallet_address, role) VALUES
    ('organizer1@example.com', 'hash_placeholder_1', '0x' || repeat('a', 40), 'organizer'),
    ('staff1@example.com',     'hash_placeholder_2', NULL,                    'staff'),
    ('ana@example.com',        'hash_placeholder_3', '0x' || repeat('b', 40), 'participant'),
    ('bogdan@example.com',     'hash_placeholder_4', '0x' || repeat('c', 40), 'participant'),
    ('maria@example.com',      'hash_placeholder_5', '0x' || repeat('d', 40), 'participant');


INSERT INTO organizer (user_id, name, description) VALUES
    (1, 'Demo Events SRL', 'Organizator de concerte si festivaluri.');


INSERT INTO venue (name, address, city) VALUES
    ('Arena Demo',  'Str. Exemplu 1',  'Bucuresti'),
    ('Sala Demo',   'Bd. Exemplu 25',  'Cluj-Napoca');

INSERT INTO event (organizer_id, venue_id, title, description, category, start_date, end_date, status) VALUES
    (1, 1, 'Concert Rock Demo',       'Concert rock cu trupe locale.',  'concert',  '2027-03-15 20:00', '2027-03-15 23:00', 'active'),
    (1, 1, 'Festival Electronic Demo','Festival de muzica electronica.','festival', '2027-06-20 16:00', '2027-06-21 02:00', 'active'),
    (1, 2, 'Stand-up Night',          'Seara de stand-up comedy.',      'comedy',   '2027-02-10 20:00', NULL,               'cancelled');

INSERT INTO event_staff (event_id, user_id) VALUES
    (1, 2),
    (2, 2);

INSERT INTO ticket_type (event_id, name, price, total_supply, sold) VALUES
    (1, 'Standard',   50000000000000000, 100, 3),
    (1, 'VIP',       150000000000000000,  20, 1),
    (2, 'Early Bird', 80000000000000000,  50, 0),
    (3, 'General',    30000000000000000,  30, 1);

INSERT INTO ticket (ticket_type_id, owner_id, token_id, status, original_price) VALUES
    (1, 3, 1, 'valid',    50000000000000000),
    (1, 4, 2, 'used',     50000000000000000),
    (1, 5, 3, 'listed',   50000000000000000),
    (2, 3, 4, 'valid',   150000000000000000),
    (4, 4, 5, 'refunded', 30000000000000000);

INSERT INTO resale_listing (ticket_id, seller_id, price, status) VALUES
    (2, 5, 50000000000000000, 'sold'),
    (3, 5, 45000000000000000, 'active');

INSERT INTO ticket_transfer (ticket_id, from_user_id, to_user_id, listing_id, price) VALUES
    (2, 5, 4, 1,    50000000000000000),
    (1, 5, 3, NULL, 0);

INSERT INTO chain_transaction (ticket_id, user_id, ticket_transfer_id, tx_hash, kind, status) VALUES
    (1, 3, 2,    '0x' || repeat('1', 64), 'transfer',  'confirmed'),
    (2, 4, 1,    '0x' || repeat('2', 64), 'resale',    'confirmed'),
    (3, 5, NULL, '0x' || repeat('3', 64), 'mint',      'confirmed'),
    (5, 4, NULL, '0x' || repeat('4', 64), 'refund',    'confirmed'),
    (4, 3, NULL, '0x' || repeat('5', 64), 'mint',      'pending');

INSERT INTO scan (ticket_id, scanned_by, result, scanned_at) VALUES
    (2,    2, 'valid',        '2027-03-15 19:45'),
    (2,    2, 'already_used', '2027-03-15 19:50'),
    (NULL, 2, 'invalid',      '2027-03-15 19:55');

COMMIT;