-- notifications schema: one inbox row per WorkerReplied event.
-- Owner: Dureti. Unique event_id makes retries safe.

CREATE SCHEMA IF NOT EXISTS notifications;

CREATE TABLE notifications.notifications (
  id           UUID        PRIMARY KEY,
  event_id     UUID        NOT NULL UNIQUE,
  case_id      UUID        NOT NULL,
  reply_id     UUID        NOT NULL,
  recipient_id UUID        NOT NULL,
  message      TEXT        NOT NULL CHECK (char_length(btrim(message)) BETWEEN 1 AND 400),
  read_at      TIMESTAMPTZ NULL,
  occurred_at  TIMESTAMPTZ NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX notifications_recipient_created_idx
  ON notifications.notifications (recipient_id, created_at DESC, id DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'adip_notifications') THEN
    CREATE ROLE adip_notifications NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA notifications TO adip_notifications;
GRANT SELECT, INSERT, UPDATE ON notifications.notifications TO adip_notifications;
