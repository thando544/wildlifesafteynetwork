BEGIN;

CREATE SCHEMA IF NOT EXISTS identity;

CREATE TABLE identity.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username VARCHAR(30) NOT NULL,
    email VARCHAR(254) NOT NULL,
    password_hash TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT users_username_format
        CHECK (username ~ '^[a-z0-9_]{3,30}$'),
    CONSTRAINT users_email_not_empty
        CHECK (length(trim(email)) > 0),
    CONSTRAINT users_password_hash_not_empty
        CHECK (length(trim(password_hash)) > 0)
);

CREATE UNIQUE INDEX users_username_unique
    ON identity.users (lower(username));

CREATE UNIQUE INDEX users_email_unique
    ON identity.users (lower(email));

CREATE FUNCTION identity.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER users_set_updated_at
    BEFORE UPDATE ON identity.users
    FOR EACH ROW
    EXECUTE FUNCTION identity.set_updated_at();

COMMIT;



INSERT INTO identity.users (username, email, password_hash)
VALUES ('Thando', 'thando@shearwatervf.com', '$2b$10$KIXQ1Z5J8F1G9J8F1G9J8O');

RETURNING id;
