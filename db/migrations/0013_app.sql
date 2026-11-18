-- The collection app (app/): accounts, sign-in, collections, friends.
-- Catalog data is never copied here beyond a display snapshot; the app reads the catalog
-- through the public API like any other client.

create schema if not exists app;

create table app.account (
    id           bigint generated always as identity primary key,
    email        text not null unique check (email = lower(email)),
    handle       text unique check (handle ~ '^[a-z0-9_]{3,20}$'),   -- chosen after first sign-in
    display_name text,
    share_token  text not null unique,      -- the secret part of the collection's share link
    created_at   timestamptz not null default now()
);

-- Magic links: only a hash of the token is stored, so a database leak can't be used to sign in.
create table app.login_token (
    token_hash  text primary key,
    email       text not null,
    next_path   text,                       -- where to go after signing in
    expires_at  timestamptz not null,
    used_at     timestamptz,
    created_at  timestamptz not null default now()
);
create index on app.login_token (email, created_at);

-- Sessions: the cookie holds a random id; the table holds its hash.
create table app.session (
    id_hash     text primary key,
    account_id  bigint not null references app.account(id) on delete cascade,
    expires_at  timestamptz not null,
    created_at  timestamptz not null default now()
);
create index on app.session (account_id);

create table app.collection_item (
    id          bigint generated always as identity primary key,
    account_id  bigint not null references app.account(id) on delete cascade,
    album_id    text not null,              -- catalog album: m…, g… or r…
    release_id  bigint,                     -- the pressing, when known
    barcode     text,                       -- as scanned
    -- display snapshot from the API at the time of adding
    title       text not null,
    artist      text,
    year        smallint,
    cover_url   text,
    pressing_label text,                    -- e.g. "US 2017 · Columbia 88985462631"
    added_at    timestamptz not null default now()
);
-- One entry per album+pressing per person (two copies of the same pressing is a later feature).
create unique index collection_item_unique on app.collection_item (account_id, album_id, coalesce(release_id, 0));
create index on app.collection_item (account_id, added_at desc);

-- Friendships: one row per pair, whoever asked first.
create table app.friendship (
    requester_id bigint not null references app.account(id) on delete cascade,
    addressee_id bigint not null references app.account(id) on delete cascade,
    status       text not null default 'pending' check (status in ('pending', 'accepted')),
    created_at   timestamptz not null default now(),
    accepted_at  timestamptz,
    primary key (requester_id, addressee_id),
    check (requester_id <> addressee_id)
);
create unique index friendship_pair on app.friendship (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index on app.friendship (addressee_id, status);
