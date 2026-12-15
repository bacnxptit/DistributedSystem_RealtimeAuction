-- Distributed Real-Time Auction Database Schema

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'auction_status') THEN
        CREATE TYPE auction_status AS ENUM ('PENDING', 'ACTIVE', 'CLOSED');
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS auctions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    start_price NUMERIC(14, 2) NOT NULL CHECK (start_price >= 0),
    min_increment NUMERIC(14, 2) NOT NULL CHECK (min_increment > 0),
    current_price NUMERIC(14, 2) NOT NULL CHECK (current_price >= 0),
    highest_bidder_id VARCHAR(128),
    winner_id VARCHAR(128),
    bid_count INTEGER NOT NULL DEFAULT 0,
    status auction_status NOT NULL DEFAULT 'PENDING',
    duration_seconds INTEGER NOT NULL DEFAULT 60 CHECK (duration_seconds >= 5),
    end_time TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bids (
    id UUID PRIMARY KEY,
    auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
    user_id VARCHAR(128) NOT NULL,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    handled_by_node VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bids_auction_created ON bids (auction_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bids_auction_amount ON bids (auction_id, amount DESC);
CREATE INDEX IF NOT EXISTS idx_auctions_status_end_time ON auctions (status, end_time);

-- Seed initial Vietnamese car license plate auctions if table is empty (VND, PENDING until started)
INSERT INTO auctions (id, title, description, start_price, min_increment, current_price, status, duration_seconds, end_time)
SELECT
    '11111111-1111-4111-8111-111111111111'::uuid,
    '30K-888.88',
    'Xe con không kinh doanh — Biển số ngũ quý 8 tại Hà Nội',
    40000000,
    5000000,
    40000000,
    'PENDING',
    60,
    NULL
WHERE NOT EXISTS (SELECT 1 FROM auctions);

INSERT INTO auctions (id, title, description, start_price, min_increment, current_price, status, duration_seconds, end_time)
SELECT
    '22222222-2222-4222-8222-222222222222'::uuid,
    '51L-999.99',
    'Xe con không kinh doanh — Biển số ngũ quý 9 tại TP. Hồ Chí Minh',
    40000000,
    5000000,
    40000000,
    'PENDING',
    60,
    NULL
WHERE NOT EXISTS (SELECT 1 FROM auctions WHERE id = '22222222-2222-4222-8222-222222222222'::uuid);

INSERT INTO auctions (id, title, description, start_price, min_increment, current_price, status, duration_seconds, end_time)
SELECT
    '33333333-3333-4333-8333-333333333333'::uuid,
    '43A-686.86',
    'Xe con không kinh doanh — Biển số lộc phát tại Đà Nẵng',
    40000000,
    5000000,
    40000000,
    'PENDING',
    60,
    NULL
WHERE NOT EXISTS (SELECT 1 FROM auctions WHERE id = '33333333-3333-4333-8333-333333333333'::uuid);

INSERT INTO auctions (id, title, description, start_price, min_increment, current_price, status, duration_seconds, end_time)
SELECT
    '44444444-4444-4444-8444-444444444444'::uuid,
    '15K-567.89',
    'Xe con không kinh doanh — Biển số sảnh tiến tại Hải Phòng',
    40000000,
    5000000,
    40000000,
    'PENDING',
    60,
    NULL
WHERE NOT EXISTS (SELECT 1 FROM auctions WHERE id = '44444444-4444-4444-8444-444444444444'::uuid);

INSERT INTO auctions (id, title, description, start_price, min_increment, current_price, status, duration_seconds, end_time)
SELECT
    '55555555-5555-4555-8555-555555555555'::uuid,
    '30L-797.99',
    'Xe con không kinh doanh — Biển số thần tài tại Hà Nội',
    40000000,
    5000000,
    40000000,
    'PENDING',
    60,
    NULL
WHERE NOT EXISTS (SELECT 1 FROM auctions WHERE id = '55555555-5555-4555-8555-555555555555'::uuid);

INSERT INTO auctions (id, title, description, start_price, min_increment, current_price, status, duration_seconds, end_time)
SELECT
    '66666666-6666-4666-8666-666666666666'::uuid,
    '51K-666.66',
    'Xe con không kinh doanh — Biển số ngũ quý 6 tại TP. Hồ Chí Minh',
    40000000,
    5000000,
    40000000,
    'PENDING',
    60,
    NULL
WHERE NOT EXISTS (SELECT 1 FROM auctions WHERE id = '66666666-6666-4666-8666-666666666666'::uuid);
