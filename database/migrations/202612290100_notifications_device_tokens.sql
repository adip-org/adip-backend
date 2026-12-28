-- notifications: FCM device tokens for OS-level push (CR-004). Owner: Dureti.
-- One row per device token. A token moves to whoever registered it last,
-- so a shared phone never pushes to the previous user.

CREATE TABLE notifications.device_tokens (
  id         UUID        PRIMARY KEY,
  user_id    UUID        NOT NULL,
  token      TEXT        NOT NULL UNIQUE CHECK (char_length(token) BETWEEN 1 AND 4096),
  platform   TEXT        NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX device_tokens_user_idx
  ON notifications.device_tokens (user_id, updated_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON notifications.device_tokens TO adip_notifications;
