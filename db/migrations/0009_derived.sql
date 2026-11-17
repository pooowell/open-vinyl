-- Derived fields: values we can work out from data we already have, each tied to the rule that
-- produced it and how well that rule tested. Rebuilt by `openvinyl derive` (also runs after
-- build-catalog). Source data is never overwritten; a derived value only fills a field the
-- pressing doesn't have.

create schema if not exists derived;

-- What each rule does. Static; edit here or in sql/derive.sql.
create table derived.rule (
    id          text primary key,
    field       text not null,
    method      text not null check (method in ('definition', 'measured', 'mined')),
    description text not null
);

insert into derived.rule (id, field, method, description) values
  ('speed.7in_45',         'speed',         'measured',   '7" single or unlabeled 7" without a speed -> 45 RPM'),
  ('speed.lp_33',          'speed',         'definition', '"LP" without a speed -> 33 1/3 RPM (Discogs defines LP as 33 1/3)'),
  ('plant.runout_mark',    'plant',         'mined',      'runout contains a mark that predicts a "Pressed By" company'),
  ('mastering.runout_mark','mastering',     'mined',      'runout contains a mark that predicts a "Mastered At" / "Lacquer Cut At" company'),
  ('year.album_earliest',  'year_earliest', 'measured',   'undated pressing is no earlier than the earliest dated pressing of its album'),
  ('year.barcode_1974',    'year_earliest', 'measured',   'a pressing with a barcode is from 1974 or later');

-- Metrics for every rule on every build, so drift between dumps is visible.
create table derived.rule_run (
    run_id            bigint not null references ops.ingest_run(id),
    rule_id           text   not null references derived.rule(id),
    values_added      integer not null,
    tested_on         integer,          -- rows the precision was measured on
    precision         real,             -- share correct where the truth is known
    holdout_precision real,             -- same, on rows the rule never saw (mined rules only)
    note              text,
    primary key (run_id, rule_id)
);

-- Runout marks -> company. 'mined' rows are replaced on every build; 'manual' rows are yours and kept.
create table derived.runout_mark (
    token        text    not null,      -- uppercase alphanumeric word as it appears in a runout
    role         text    not null check (role in ('plant', 'mastering')),
    company_id   bigint,                -- Discogs label/company id
    company_name text    not null,
    origin       text    not null default 'manual' check (origin in ('mined', 'manual')),
    support      integer,               -- training pressings with this mark and a known company
    labels       integer,               -- distinct record labels among them (guards against label prefixes)
    precision    real,
    primary key (token, role)
);

-- Mined marks you've rejected. Re-mining skips them.
create table derived.runout_mark_block (
    token text not null,
    role  text not null check (role in ('plant', 'mastering')),
    note  text,
    primary key (token, role)
);

create table derived.pressing_value (
    release_id bigint not null,
    field      text   not null,
    value      text   not null,
    rule_id    text   not null references derived.rule(id),
    confidence real   not null,
    detail     jsonb,                   -- e.g. which runout mark matched
    primary key (release_id, field)
);
create index on derived.pressing_value (field);
