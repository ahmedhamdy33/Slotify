-- Slotify PostgreSQL Schema (Phase 1)
-- Enforces SRS constraints including FR-16 / NFR-13 overlap exclusion,
-- 30-minute slot granularity, soft-delete flags, and Africa/Cairo timestamptz columns.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- NFR-16: Areas and cities stored as data in the database
CREATE TABLE IF NOT EXISTS areas (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  name_ar VARCHAR(100),
  city VARCHAR(100) NOT NULL DEFAULT 'Cairo',
  city_ar VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (name, city)
);

-- Sports supported by Slotify courts
CREATE TABLE IF NOT EXISTS sports (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL UNIQUE,
  name_ar VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Users: Player, Court Owner, Admin (SUPER_ADMIN, SUPPORT_ADMIN, MODERATOR)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  mobile VARCHAR(20) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  date_of_birth DATE,
  photo TEXT,
  role VARCHAR(20) NOT NULL CHECK (role IN ('PLAYER', 'OWNER', 'ADMIN')),
  admin_type VARCHAR(20) CHECK (
    admin_type IS NULL OR admin_type IN ('SUPER_ADMIN', 'SUPPORT_ADMIN', 'MODERATOR')
  ),
  total_fines NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (total_fines >= 0),
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_admin_type_role_check CHECK (
    (role = 'ADMIN' AND admin_type IS NOT NULL) OR
    (role <> 'ADMIN' AND admin_type IS NULL)
  )
);

-- Venues owned by Court Owners and located in an Area
CREATE TABLE IF NOT EXISTS venues (
  id SERIAL PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  area_id INTEGER NOT NULL REFERENCES areas(id),
  name VARCHAR(150) NOT NULL,
  name_ar VARCHAR(150),
  address TEXT NOT NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Courts belonging to a Venue and associated with one Sport
CREATE TABLE IF NOT EXISTS courts (
  id SERIAL PRIMARY KEY,
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  sport_id INTEGER NOT NULL REFERENCES sports(id),
  name VARCHAR(150) NOT NULL,
  name_ar VARCHAR(150),
  price_per_hour NUMERIC(10, 2) NOT NULL CHECK (price_per_hour > 0),
  open_time TIME NOT NULL,
  close_time TIME NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  rejection_reason TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT courts_hours_check CHECK (close_time > open_time)
);

-- Closed periods (holidays or maintenance) blocking court availability
CREATE TABLE IF NOT EXISTS closed_periods (
  id SERIAL PRIMARY KEY,
  court_id INTEGER NOT NULL REFERENCES courts(id),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT closed_periods_range_check CHECK (end_at > start_at)
);

-- Bookings (ONLINE or MANUAL walk-in)
-- FR-16, NFR-13: EXCLUDE constraint guarantees no overlapping CONFIRMED bookings per court
CREATE TABLE IF NOT EXISTS bookings (
  id SERIAL PRIMARY KEY,
  booking_number VARCHAR(32) NOT NULL UNIQUE,
  court_id INTEGER NOT NULL REFERENCES courts(id),
  player_id INTEGER REFERENCES users(id),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'CONFIRMED' CHECK (
    status IN ('CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW')
  ),
  source VARCHAR(10) NOT NULL DEFAULT 'ONLINE' CHECK (source IN ('ONLINE', 'MANUAL')),
  customer_name VARCHAR(120),
  customer_phone VARCHAR(20),
  price_per_hour NUMERIC(10, 2) NOT NULL CHECK (price_per_hour > 0),
  total_price NUMERIC(10, 2) NOT NULL CHECK (total_price >= 0),
  deposit_amount NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  deposit_status VARCHAR(20) NOT NULL DEFAULT 'PAID' CHECK (
    deposit_status IN ('PAID', 'RETURNED', 'FORFEITED')
  ),
  commission_rate NUMERIC(5, 2) NOT NULL DEFAULT 10.00 CHECK (
    commission_rate >= 0 AND commission_rate <= 100
  ),
  commission_amount NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
  fine_amount NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (fine_amount >= 0),
  reminder_sent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ,
  CONSTRAINT bookings_end_after_start_check CHECK (end_at > start_at),
  CONSTRAINT bookings_duration_30min_check CHECK (
    MOD(EXTRACT(EPOCH FROM (end_at - start_at))::numeric, 1800) = 0
  ),
  CONSTRAINT bookings_no_overlap_confirmed EXCLUDE USING gist (
    court_id WITH =,
    tstzrange(start_at, end_at) WITH &&
  ) WHERE (status = 'CONFIRMED')
);

-- Simulated payment records linked to bookings
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  method VARCHAR(30) NOT NULL CHECK (method IN ('CARD', 'VODAFONE_CASH', 'INSTAPAY', 'FAWRY')),
  status VARCHAR(20) NOT NULL CHECK (status IN ('SUCCESS', 'FAILED')),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Reviews (one per completed booking, soft-deletable by Moderator)
CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id),
  court_id INTEGER NOT NULL REFERENCES courts(id),
  player_id INTEGER NOT NULL REFERENCES users(id),
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Player favorite courts
CREATE TABLE IF NOT EXISTS favorites (
  player_id INTEGER NOT NULL REFERENCES users(id),
  court_id INTEGER NOT NULL REFERENCES courts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, court_id)
);

-- User complaints managed by Support Admin
CREATE TABLE IF NOT EXISTS complaints (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  subject VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Hashed email OTP codes (6 digits, 5-minute TTL)
CREATE TABLE IF NOT EXISTS otp_codes (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Platform configuration settings (e.g. default 10% commission rate)
CREATE TABLE IF NOT EXISTS platform_settings (
  key VARCHAR(64) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for common lookup and filtering paths
CREATE INDEX IF NOT EXISTS idx_venues_area_id ON venues (area_id);
CREATE INDEX IF NOT EXISTS idx_venues_owner_id ON venues (owner_id);
CREATE INDEX IF NOT EXISTS idx_courts_venue_id ON courts (venue_id);
CREATE INDEX IF NOT EXISTS idx_courts_sport_status ON courts (sport_id, status) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_closed_periods_court_id ON closed_periods (court_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_bookings_court_start ON bookings (court_id, start_at);
CREATE INDEX IF NOT EXISTS idx_bookings_player_id ON bookings (player_id);
CREATE INDEX IF NOT EXISTS idx_reviews_court_id ON reviews (court_id) WHERE is_deleted = FALSE;
CREATE INDEX IF NOT EXISTS idx_otp_codes_user_id ON otp_codes (user_id);
