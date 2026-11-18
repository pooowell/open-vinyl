-- Developer accounts, API keys, plans and usage for the hosted API (openvinyl.dev).
-- The website (web/) signs developers in and manages keys; the API (src/openvinyl/keys.py)
-- checks keys, enforces each plan's limits and records usage.

create schema if not exists account;

create table account.plan (
    name        text primary key,
    per_minute  integer not null,      -- burst: token bucket size, refilled evenly over a minute
    per_day     integer not null,      -- quota, resets at 00:00 UTC
    description text not null
);
insert into account.plan (name, per_minute, per_day, description) values
  ('free',    60,   10000,  'For apps and side projects'),
  ('partner', 600,  500000, 'For shops and apps that contribute data back');

create table account.developer (
    id          bigint generated always as identity primary key,
    email       text not null unique check (email = lower(email)),
    name        text,
    plan        text not null default 'free' references account.plan(name),
    created_at  timestamptz not null default now(),
    disabled_at timestamptz                -- set to cut off every key at once
);

-- Sign-in links: only a hash of the token is stored.
create table account.login_token (
    token_hash  text primary key,
    email       text not null,
    next_path   text,
    expires_at  timestamptz not null,
    used_at     timestamptz,
    created_at  timestamptz not null default now()
);
create index on account.login_token (email, created_at);

create table account.session (
    id_hash      text primary key,
    developer_id bigint not null references account.developer(id) on delete cascade,
    expires_at   timestamptz not null,
    created_at   timestamptz not null default now()
);
create index on account.session (developer_id);

-- API keys look like ov_live_<32 random chars>. Only a SHA-256 hash is stored; the full key is
-- shown once, at creation. `prefix` (the first 12 characters) identifies a key in the dashboard.
create table account.api_key (
    id           bigint generated always as identity primary key,
    developer_id bigint not null references account.developer(id) on delete cascade,
    name         text not null,
    prefix       text not null unique,
    key_hash     text not null unique,
    created_at   timestamptz not null default now(),
    last_used_at timestamptz,
    revoked_at   timestamptz
);
create index on account.api_key (developer_id);

-- Requests per key per UTC day. Written in batches by the API, read by the dashboard.
create table account.api_usage (
    key_id    bigint not null references account.api_key(id) on delete cascade,
    day       date   not null,
    requests  integer not null default 0,
    limited   integer not null default 0,   -- requests refused with 429
    primary key (key_id, day)
);
