-- Fill derived.pressing_value and record each rule's metrics in derived.rule_run.
-- Run by openvinyl.derive in one transaction; :run_id is substituted before execution.

-- ---------------------------------------------------------------- inputs
create temp table d_tok on commit drop as
select distinct i.release_id, t as tok
  from discogs.release_identifier i,
       regexp_split_to_table(upper(i.value), '[^[:alnum:]]+') t
 where i.type = 'Matrix / Runout' and length(t) between 2 and 20 and t !~ '^[0-9]+$';

create temp table d_truth on commit drop as
select release_id,
       case when entity_type_name = 'Pressed By' then 'plant' else 'mastering' end as role,
       company_id, max(name) as name
  from discogs.release_company
 where entity_type_name in ('Pressed By', 'Mastered At', 'Lacquer Cut At') and company_id is not null
 group by 1, 2, 3;
create index on d_truth (release_id, role);

create temp table d_fmt on commit drop as
select release_id,
       bool_or(descriptions && array['7"'])                         as is7,
       bool_or('LP' = any(descriptions))                            as is_lp,
       bool_or(descriptions && array['EP', 'LP', 'Album'])          as ep_or_album,
       bool_or(descriptions && array['33 ⅓ RPM', '45 RPM', '78 RPM', '16 ⅔ RPM']) as has_speed,
       min(case when descriptions && array['45 RPM'] then '45' when descriptions && array['33 ⅓ RPM'] then '33' end) as speed,
       sum(cardinality(array(select d from unnest(descriptions) d
                             where d in ('33 ⅓ RPM', '45 RPM', '78 RPM', '16 ⅔ RPM')))) as n_speeds
  from discogs.release_format where name = 'Vinyl' group by 1;

-- ---------------------------------------------------------------- runout marks
-- Mine on 90% of pressings (release_id % 10 <> 0); the other 10% is the holdout.
-- Keep a mark if it appears on >= 100 pressings with a known company, across >= 10 labels
-- (so a label's own catalog prefix doesn't count), and names the same company >= 90% of the time.
delete from derived.runout_mark where origin = 'mined';

insert into derived.runout_mark (token, role, company_id, company_name, origin, support, labels, precision)
with has_role as (select distinct release_id, role from d_truth),
lab as (select release_id, min(label_id) as label_id from discogs.release_label group by 1),
sup as (select t.tok, h.role, count(*) as support, count(distinct l.label_id) as labels
          from d_tok t join has_role h using (release_id) left join lab l using (release_id)
         where t.release_id % 10 <> 0 group by 1, 2),
hit as (select t.tok, tr.role, tr.company_id, max(tr.name) as name, count(*) as n
          from d_tok t join d_truth tr using (release_id)
         where t.release_id % 10 <> 0 group by 1, 2, 3),
best as (select distinct on (tok, role) * from hit order by tok, role, n desc)
select b.tok, b.role, b.company_id, b.name, 'mined', s.support, s.labels, b.n::real / s.support
  from best b join sup s using (tok, role)
 where s.support >= 100 and s.labels >= 10 and b.n::real / s.support >= 0.9
   and not exists (select 1 from derived.runout_mark_block x where x.token = b.tok and x.role = b.role)
   and not exists (select 1 from derived.runout_mark m where m.token = b.tok and m.role = b.role);

-- One prediction per pressing and role: the most precise matching mark.
create temp table d_pred on commit drop as
select distinct on (t.release_id, m.role) t.release_id, m.role, m.company_id, m.company_name, m.token,
       coalesce(m.precision, 0.95) as precision
  from d_tok t join derived.runout_mark m on m.token = t.tok
 order by t.release_id, m.role, m.precision desc nulls last, m.support desc nulls last;

-- ---------------------------------------------------------------- write values
truncate derived.pressing_value;

-- speed
insert into derived.pressing_value (release_id, field, value, rule_id, confidence)
select f.release_id, 'speed', '45 RPM', 'speed.7in_45', 0.9
  from d_fmt f join catalog.pressing p using (release_id)
 where f.is7 and not f.ep_or_album and not f.has_speed;

insert into derived.pressing_value (release_id, field, value, rule_id, confidence)
select f.release_id, 'speed', '33 ⅓ RPM', 'speed.lp_33', 0.95
  from d_fmt f join catalog.pressing p using (release_id)
 where f.is_lp and not f.is7 and not f.has_speed
on conflict do nothing;

-- plant / mastering: only where Discogs has no such credit
insert into derived.pressing_value (release_id, field, value, rule_id, confidence, detail)
select d.release_id, d.role, d.company_name, d.role || '.runout_mark', d.precision,
       jsonb_build_object('mark', d.token, 'discogs_company_id', d.company_id)
  from d_pred d join catalog.pressing p using (release_id)
 where not exists (select 1 from d_truth t where t.release_id = d.release_id and t.role = d.role);

-- earliest possible year for undated pressings: the stronger of the two bounds
insert into derived.pressing_value (release_id, field, value, rule_id, confidence, detail)
select release_id, 'year_earliest', bound::text,
       case when bound = album_min then 'year.album_earliest' else 'year.barcode_1974' end,
       case when bound = album_min then 0.96 else 0.99 end,
       jsonb_build_object('album_earliest', album_min, 'has_barcode', has_barcode)
  from (select p.release_id, p.has_barcode, a.album_min,
               greatest(a.album_min, case when p.has_barcode then 1974 end) as bound
          from catalog.pressing p
          left join (select album_id, min(year) as album_min from catalog.pressing
                      where year is not null and album_link <> 'own' group by 1) a using (album_id)
         where p.year is null) x
 where bound is not null;

-- ---------------------------------------------------------------- metrics
create temp table d_metric (rule_id text, tested_on integer, precision real, holdout_precision real, note text) on commit drop;

insert into d_metric
select 'speed.7in_45', count(*), avg((speed = '45')::int),  null,
       'measured on 7" singles that state one speed; stated speeds lean toward unusual ones'
  from d_fmt where is7 and not ep_or_album and n_speeds = 1;

insert into d_metric values ('speed.lp_33', null, null, null, 'Discogs definition of LP; stated LP speeds are mostly 45 RPM exceptions, so not measurable');

insert into d_metric
select p.role || '.runout_mark', count(*),
       avg((exists (select 1 from d_truth t where t.release_id = p.release_id and t.role = p.role and t.company_id = p.company_id))::int) filter (where p.release_id % 10 <> 0),
       avg((exists (select 1 from d_truth t where t.release_id = p.release_id and t.role = p.role and t.company_id = p.company_id))::int) filter (where p.release_id % 10 = 0),
       (select count(*) from derived.runout_mark m where m.role = p.role) || ' marks'
  from d_pred p
 where exists (select 1 from d_truth t where t.release_id = p.release_id and t.role = p.role)
 group by p.role;

-- leave-one-out: is a dated pressing no earlier than the earliest OTHER dated pressing in its album?
insert into d_metric
select 'year.album_earliest', count(*), avg((year >= other_min)::int), null, 'leave-one-out on dated pressings'
  from (select p.year,
               -- earliest year among the album's OTHER pressings: y1, unless this is the only one at y1
               case when p.year > a.y1 or a.n_at_y1 > 1 then a.y1 else a.y2 end as other_min
          from catalog.pressing p
          join (select album_id, min(year) as y1,
                       count(*) filter (where year = y_min) as n_at_y1,
                       min(year) filter (where year > y_min) as y2
                  from (select album_id, year, min(year) over (partition by album_id) as y_min
                          from catalog.pressing where year is not null and album_link <> 'own') s
                 group by album_id) a using (album_id)
         where p.year is not null and p.album_link <> 'own') z
 where other_min is not null;

insert into d_metric
select 'year.barcode_1974', count(*), avg((year >= 1974)::int), null, 'dated pressings with a barcode'
  from catalog.pressing where has_barcode and year is not null;

-- Measured rules carry their measured precision as confidence (mined marks keep their own per-mark precision).
update derived.pressing_value v set confidence = m.precision
  from d_metric m
 where m.rule_id = v.rule_id and m.precision is not null and v.rule_id not like '%.runout_mark';

insert into derived.rule_run (run_id, rule_id, values_added, tested_on, precision, holdout_precision, note)
select :run_id, r.id,
       (select count(*) from derived.pressing_value v where v.rule_id = r.id),
       m.tested_on, m.precision, m.holdout_precision, m.note
  from derived.rule r left join d_metric m on m.rule_id = r.id;

analyze derived.pressing_value;
