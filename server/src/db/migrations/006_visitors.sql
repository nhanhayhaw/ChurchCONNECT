-- ============================================================================
-- 006 - Visitors
--
-- A visitor is somebody who has come to a service but is not (yet) a member.
-- They are kept apart from `members` on purpose: a member row needs a gender
-- and a join date, is counted in every membership statistic, is picked up by
-- the absence engine after a week away and by birthday reminders. None of
-- that fits a person who walked in once. Visitors instead get a short record,
-- a log of each visit, a contact trail, and a one-way door into `members`
-- (visitors.converted_member_id) when they decide to stay.
--
-- Three tables:
--   visitors          one row per person
--   visitor_visits    one row per visit (optionally tied to the service register)
--   visitor_contacts  the follow-up conversation, same shape as follow_up_notes
--
-- Plus `visitor_headcount` on attendance_services: the number of guests
-- present who did not fill in a welcome card, so the total is still known.
--
-- Additive and safe on a populated database. Row level security is switched
-- on for the new tables exactly as 003 did for the existing ones - the owner
-- bypasses it, anon and authenticated (Supabase) get nothing.
-- ============================================================================

BEGIN;

CREATE TABLE visitors (
  id                    BIGSERIAL PRIMARY KEY,
  first_name            VARCHAR(80)  NOT NULL,
  last_name             VARCHAR(80)  NOT NULL,
  gender                VARCHAR(10)  CHECK (gender IN ('male','female')),
  date_of_birth         DATE,
  phone                 VARCHAR(30),
  email                 VARCHAR(150),
  address               TEXT,

  first_visit_date      DATE         NOT NULL DEFAULT CURRENT_DATE,
  how_heard             VARCHAR(30)  CHECK (how_heard IN (
                          'invited_by_member','walk_in','outreach','social_media','online','family','other')),
  invited_by_member_id  BIGINT REFERENCES members(id) ON DELETE SET NULL,
  invited_by_name       VARCHAR(120),
  church_elsewhere      VARCHAR(160),                        -- "already worships at ..."
  wants_contact         BOOLEAN      NOT NULL DEFAULT TRUE,
  prayer_request        TEXT,
  notes                 TEXT,

  status                VARCHAR(20)  NOT NULL DEFAULT 'new' CHECK (status IN (
                          'new','following_up','returning','converted','not_continuing')),
  assigned_to           BIGINT REFERENCES users(id) ON DELETE SET NULL,
  next_follow_up_date   DATE,
  last_contact_at       TIMESTAMPTZ,

  converted_member_id   BIGINT REFERENCES members(id) ON DELETE SET NULL,
  converted_at          TIMESTAMPTZ,
  closed_reason         VARCHAR(200),                        -- why "not continuing"

  created_by            BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by            BIGINT REFERENCES users(id) ON DELETE SET NULL,
  deleted_at            TIMESTAMPTZ,
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_visitors_dob_sane   CHECK (date_of_birth IS NULL OR date_of_birth <= CURRENT_DATE),
  CONSTRAINT chk_visitors_first_visit CHECK (first_visit_date <= CURRENT_DATE)
);
CREATE TRIGGER trg_visitors_updated BEFORE UPDATE ON visitors
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX idx_visitors_status      ON visitors (status) WHERE deleted_at IS NULL;
CREATE INDEX idx_visitors_first_visit ON visitors (first_visit_date);
CREATE INDEX idx_visitors_assigned    ON visitors (assigned_to);
CREATE INDEX idx_visitors_converted   ON visitors (converted_member_id);
CREATE INDEX idx_visitors_name        ON visitors (LOWER(last_name), LOWER(first_name));

-- ---------------------------------------------------------------------------
-- visitor_visits
-- One row per visit. service_id ties the visit to the attendance register when
-- it was logged from the Record Attendance screen; a visit logged by hand on
-- the visitor's profile has a date only.
-- ---------------------------------------------------------------------------
CREATE TABLE visitor_visits (
  id            BIGSERIAL PRIMARY KEY,
  visitor_id    BIGINT      NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
  visit_date    DATE        NOT NULL,
  service_id    BIGINT REFERENCES attendance_services(id) ON DELETE SET NULL,
  notes         VARCHAR(500),
  recorded_by   BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_visits_date_sane CHECK (visit_date <= CURRENT_DATE)
);
CREATE INDEX idx_visitor_visits_visitor ON visitor_visits (visitor_id, visit_date DESC);
CREATE INDEX idx_visitor_visits_service ON visitor_visits (service_id);
-- The same person cannot be logged twice for the same service, nor twice on
-- the same day when no service is given. COALESCE because NULL <> NULL.
CREATE UNIQUE INDEX uq_visitor_visit ON visitor_visits (visitor_id, visit_date, COALESCE(service_id, 0));

-- ---------------------------------------------------------------------------
-- visitor_contacts
-- ---------------------------------------------------------------------------
CREATE TABLE visitor_contacts (
  id             BIGSERIAL PRIMARY KEY,
  visitor_id     BIGINT      NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
  author_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  note           TEXT        NOT NULL,
  contact_method VARCHAR(20) CHECK (contact_method IN ('phone','sms','whatsapp','visit','email','in_person','other')),
  status_at_time VARCHAR(20),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_visitor_contacts_parent ON visitor_contacts (visitor_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Headcount of guests who did not leave their details.
-- ---------------------------------------------------------------------------
ALTER TABLE attendance_services
  ADD COLUMN visitor_headcount SMALLINT CHECK (visitor_headcount IS NULL OR visitor_headcount >= 0);

-- ---------------------------------------------------------------------------
-- Row level security, as in 003. A no-op for the application's own role
-- (table owner), a closed door for Supabase's anon/authenticated roles.
-- ---------------------------------------------------------------------------
ALTER TABLE visitors         ENABLE ROW LEVEL SECURITY;
ALTER TABLE visitor_visits   ENABLE ROW LEVEL SECURITY;
ALTER TABLE visitor_contacts ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Permissions. Mirrors DEFAULT_ROLES in server/src/config/permissions.ts.
-- Ushers and protocol capture visitors at the door (department leaders),
-- Tele Pastors and the Pastor follow them up, the Church Administrator sees
-- the whole funnel, a Viewer reads only. Idempotent: a role that already
-- carries the permission is left alone.
-- ---------------------------------------------------------------------------
UPDATE roles
   SET permissions = permissions || '["visitors:read","visitors:manage"]'::jsonb,
       updated_at  = NOW()
 WHERE name IN ('pastor','church_admin','department_leader','tele_pastor')
   AND NOT permissions ? 'visitors:read';

UPDATE roles
   SET permissions = permissions || '["visitors:read"]'::jsonb,
       updated_at  = NOW()
 WHERE name = 'viewer'
   AND NOT permissions ? 'visitors:read';

COMMIT;
