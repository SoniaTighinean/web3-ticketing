
CREATE TABLE users (
    user_id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email           VARCHAR(255) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    wallet_address  VARCHAR(42) UNIQUE,
    role            VARCHAR(20) NOT NULL
                    CHECK (role IN ('participant', 'organizer', 'staff')),
    created_at      TIMESTAMP NOT NULL DEFAULT NOW()
);


CREATE TABLE organizer (
    user_id      INTEGER PRIMARY KEY
                 REFERENCES users(user_id) ON DELETE CASCADE,
    name         VARCHAR(150) NOT NULL,
    description  TEXT
);

CREATE TABLE venue (
    venue_id  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name      VARCHAR(150) NOT NULL,
    address   VARCHAR(255) NOT NULL,
    city      VARCHAR(100) NOT NULL
);


CREATE TABLE event (
    event_id      INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organizer_id  INTEGER NOT NULL REFERENCES organizer(user_id),
    venue_id      INTEGER NOT NULL REFERENCES venue(venue_id),
    title         VARCHAR(150) NOT NULL,
    description   TEXT,
    category      VARCHAR(50) NOT NULL,
    start_date    TIMESTAMP NOT NULL,
    end_date      TIMESTAMP,
    status        VARCHAR(20) NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'cancelled', 'completed')),
    CHECK (end_date IS NULL OR end_date > start_date)
);


CREATE TABLE ticket_type (
    ticket_type_id  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id        INTEGER NOT NULL REFERENCES event(event_id) ON DELETE CASCADE,
    name            VARCHAR(100) NOT NULL,
    price           NUMERIC(78, 0) NOT NULL CHECK (price >= 0),  
    total_supply    INTEGER NOT NULL CHECK (total_supply > 0),
    sold            INTEGER NOT NULL DEFAULT 0,
    UNIQUE (event_id, name),
    CHECK (sold >= 0 AND sold <= total_supply)
);

CREATE TABLE event_staff (
    event_id  INTEGER NOT NULL REFERENCES event(event_id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    PRIMARY KEY (event_id, user_id)
);


CREATE TABLE ticket (
    ticket_id       INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ticket_type_id  INTEGER NOT NULL REFERENCES ticket_type(ticket_type_id),
    owner_id        INTEGER NOT NULL REFERENCES users(user_id),
    -- NULL pana la mintarea ulterioara; token_id ramane unic cand este completat.
    token_id        BIGINT UNIQUE,
    status          VARCHAR(20) NOT NULL DEFAULT 'valid'
                    CHECK (status IN ('valid', 'listed', 'used', 'refunded')),
    original_price  NUMERIC(78, 0) NOT NULL CHECK (original_price >= 0)
);


CREATE TABLE resale_listing (
    resale_listing_id  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ticket_id          INTEGER NOT NULL REFERENCES ticket(ticket_id),
    seller_id          INTEGER NOT NULL REFERENCES users(user_id),
    price              NUMERIC(78, 0) NOT NULL CHECK (price >= 0),
    status             VARCHAR(20) NOT NULL DEFAULT 'active'
                       CHECK (status IN ('active', 'sold', 'cancelled')),
    created_at         TIMESTAMP NOT NULL DEFAULT NOW()
);


CREATE UNIQUE INDEX uq_resale_listing_active_ticket
    ON resale_listing(ticket_id)
    WHERE status = 'active';

CREATE TABLE ticket_transfer (
    ticket_transfer_id  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ticket_id           INTEGER NOT NULL REFERENCES ticket(ticket_id),
    from_user_id        INTEGER NOT NULL REFERENCES users(user_id),
    to_user_id          INTEGER NOT NULL REFERENCES users(user_id),
    listing_id          INTEGER UNIQUE REFERENCES resale_listing(resale_listing_id),
    price               NUMERIC(78, 0) NOT NULL DEFAULT 0 CHECK (price >= 0),
    created_at          TIMESTAMP NOT NULL DEFAULT NOW(),
    CHECK (from_user_id <> to_user_id)
);

CREATE TABLE chain_transaction (
    chain_transaction_id  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ticket_id             INTEGER REFERENCES ticket(ticket_id),
    user_id               INTEGER REFERENCES users(user_id),
    ticket_transfer_id    INTEGER REFERENCES ticket_transfer(ticket_transfer_id),
    tx_hash               VARCHAR(66) NOT NULL UNIQUE,
    kind                  VARCHAR(30) NOT NULL
                          CHECK (kind IN ('mint', 'transfer', 'resale', 'refund', 'mark_used')),
    status                VARCHAR(20) NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'confirmed', 'failed')),
    created_at            TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE scan (
    scan_id     INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ticket_id   INTEGER REFERENCES ticket(ticket_id),   -- NULL daca biletul nu exista
    scanned_by  INTEGER NOT NULL REFERENCES users(user_id),
    result      VARCHAR(20) NOT NULL
                CHECK (result IN ('valid', 'already_used', 'invalid', 'expired')),
    scanned_at  TIMESTAMP NOT NULL DEFAULT NOW()
);


CREATE INDEX idx_event_organizer          ON event(organizer_id);
CREATE INDEX idx_event_venue              ON event(venue_id);
CREATE INDEX idx_ticket_owner             ON ticket(owner_id);
CREATE INDEX idx_ticket_type              ON ticket(ticket_type_id);
CREATE INDEX idx_ticket_transfer_ticket   ON ticket_transfer(ticket_id);
CREATE INDEX idx_chain_tx_ticket          ON chain_transaction(ticket_id);
CREATE INDEX idx_chain_tx_status          ON chain_transaction(status);
CREATE INDEX idx_scan_ticket              ON scan(ticket_id);
