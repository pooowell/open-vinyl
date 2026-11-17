-- Data audit: one row of yes/no flags per vinyl pressing, then aggregate however you like.
-- Rebuild:  psql -d openvinyl -f src/openvinyl/sql/audit.sql   (about a few minutes)
-- Query:    select ... from audit.pressing group by decade / country / genre

create schema if not exists audit;
drop table if exists audit.pressing;
set work_mem = '512MB';

create table audit.pressing as
with lab as (
  select release_id,
         bool_or(name not ilike 'Not On Label%')                                   as real_label,
         bool_or(name ilike 'Not On Label%')                                       as self_released,
         bool_or(coalesce(lower(catno), 'none') not in ('none', ''))               as real_catno
    from discogs.release_label group by 1
), ident as (
  select release_id,
         bool_or(type = 'Barcode')                 as barcode,
         count(*) filter (where type = 'Matrix / Runout') as runouts,
         bool_or(type = 'Label Code')              as label_code,
         bool_or(type = 'Rights Society')          as rights_society,
         bool_or(type = 'Pressing Plant ID')       as plant_id
    from discogs.release_identifier group by 1
), comp as (
  select release_id,
         bool_or(entity_type_name in ('Pressed By', 'Manufactured By', 'Made By')) as plant,
         bool_or(entity_type_name in ('Mastered At', 'Lacquer Cut At'))            as mastering
    from discogs.release_company group by 1
), trk as (
  select release_id, count(*) as tracks, count(*) filter (where coalesce(duration, '') <> '') as timed
    from discogs.release_track group by 1
), fmt as (
  select release_id,
         bool_or(descriptions && array['12"', '7"', '10"', 'LP', '11"', '8"', '9"', '6"', '5"']) as size,
         bool_or(descriptions && array['33 ⅓ RPM', '45 RPM', '78 RPM', '16 ⅔ RPM'])          as speed,
         bool_or(descriptions && array['Stereo', 'Mono', 'Quadraphonic'])                      as channels
    from discogs.release_format where name = 'Vinyl' group by 1
), mb as (
  select p.release_id,
         bool_or(r.barcode is not null and r.barcode <> '') as mb_barcode,
         bool_or(ca.id is not null)                         as caa_front,
         bool_or(e.caa_image_id is not null)                as embedded
    from catalog.pressing p
    join musicbrainz.release r on r.gid = p.mb_release
    left join cover_art_archive.cover_art ca on ca.release = r.id
         and exists (select 1 from cover_art_archive.cover_art_type t where t.id = ca.id and t.type_id = 1)
    left join cover.embedding e on e.caa_image_id = ca.id
   group by 1
)
select p.release_id,
       p.album_id,
       p.album_link,
       (p.year / 10 * 10)::int                                   as decade,
       p.year,
       coalesce(nullif(p.country, ''), '(none)')                 as country,
       coalesce(r.genres[1], '(none)')                           as genre,
       r.data_quality,
       -- what was pressed
       p.year is not null                                        as has_year,
       r.released ~ '^\d{4}-\d{2}-\d{2}$' and r.released !~ '-00' as has_full_date,
       coalesce(p.country, '') not in ('', 'Unknown')            as has_country,
       coalesce(lab.real_label, false)                           as has_label,
       coalesce(lab.self_released, false)                        as self_released,
       coalesce(lab.real_catno, false)                           as has_catno,
       coalesce(fmt.size, false)                                 as has_size,
       coalesce(fmt.speed, false)                                as has_speed,
       coalesce(fmt.channels, false)                             as has_channels,
       -- identifiers
       coalesce(ident.barcode, false)                            as has_barcode,
       coalesce(mb.mb_barcode, false) and not coalesce(ident.barcode, false) as barcode_from_mb_only,
       coalesce(ident.runouts, 0) > 0                            as has_runout,
       coalesce(ident.runouts, 0) >= 2                           as has_runout_both_sides,
       coalesce(ident.label_code, false)                         as has_label_code,
       coalesce(ident.rights_society, false)                     as has_rights_society,
       -- manufacturing
       coalesce(comp.plant, false) or coalesce(ident.plant_id, false) as has_plant,
       coalesce(comp.mastering, false)                           as has_mastering,
       -- content
       coalesce(trk.tracks, 0) > 0                               as has_tracklist,
       coalesce(trk.tracks, 0) > 0 and trk.timed = trk.tracks    as has_all_durations,
       r.raw ? 'extraartists'                                    as has_credits,
       r.raw ? 'notes'                                           as has_notes,
       cardinality(r.styles) > 0                                 as has_style,
       -- links out
       p.album_link = 'discogs_master'                           as has_master,
       p.mb_release is not null                                  as has_mb,
       coalesce(mb.caa_front, false)                             as has_cover,
       coalesce(mb.embedded, false)                              as has_embedding,
       a.wikidata_qid is not null                                as album_has_wikidata
  from catalog.pressing p
  join discogs.release r on r.id = p.release_id
  join catalog.album a on a.id = p.album_id
  left join lab   on lab.release_id   = p.release_id
  left join ident on ident.release_id = p.release_id
  left join comp  on comp.release_id  = p.release_id
  left join trk   on trk.release_id   = p.release_id
  left join fmt   on fmt.release_id   = p.release_id
  left join mb    on mb.release_id    = p.release_id;

alter table audit.pressing add primary key (release_id);
create index on audit.pressing (decade);
create index on audit.pressing (year);
analyze audit.pressing;
