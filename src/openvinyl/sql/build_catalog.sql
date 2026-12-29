-- Rebuild catalog.album and catalog.pressing. Runs in one transaction (see catalog.py).
-- Grouping rules, in order:
--   1. release has a Discogs master that exists       -> album m<master>, link discogs_master, 1.0
--   2. no master, but same first artist + normalized title as releases of exactly ONE master
--                                                     -> that master, link probable_master, 0.8
--   3. still no album, and other no-master releases share first artist + normalized title
--                                                     -> album g<lowest id>, link grouped, 0.8
--   4. otherwise                                       -> album r<release id>, link own, 1.0
-- "Various" (194) and "Unknown Artist" (355) never group by title: too many unrelated
-- compilations share titles like "Greatest Hits".

create temp table rel on commit drop as
select r.id, r.master_id, r.title, r.released, r.country,
       ra.artist_id as a0,
       discogs.norm_code(r.title) as tkey,
       exists (select 1 from discogs.master m where m.id = r.master_id) as master_exists
  from discogs.release r
  left join discogs.release_artist ra on ra.release_id = r.id and ra.position = 0;
create index on rel (a0, tkey);
analyze rel;

create temp table assign (
    release_id bigint primary key, album_id text not null, link text not null,
    confidence real not null, reason text
) on commit drop;

-- 1. Discogs masters
insert into assign
select id, 'm' || master_id, 'discogs_master', 1.0, null from rel where master_exists;

-- 2. probable master: same artist + title as releases of exactly one master
insert into assign
select n.id, 'm' || min(o.master_id), 'probable_master', 0.8,
       'same artist and title as ' || count(*) || ' release(s) in this master'
  from rel n
  join rel o on o.a0 = n.a0 and o.tkey = n.tkey and o.master_exists
 where not n.master_exists and n.a0 is not null and n.a0 not in (194, 355) and n.tkey is not null
 group by n.id
having count(distinct o.master_id) = 1;

-- 3. our own groups among what's left
insert into assign
select r.id, 'g' || min(r.id) over w, 'grouped', 0.8,
       'same artist and title as ' || (count(*) over w) - 1 || ' other release(s) without a master'
  from rel r
 where not exists (select 1 from assign a where a.release_id = r.id)
   and r.a0 is not null and r.a0 not in (194, 355) and r.tkey is not null
   and (r.a0, r.tkey) in (select a0, tkey from rel x
                           where not exists (select 1 from assign a where a.release_id = x.id)
                           group by a0, tkey having count(*) > 1)
window w as (partition by r.a0, r.tkey);

-- 4. everything else is its own album
insert into assign
select id, 'r' || id, 'own', 1.0, null from rel r
 where not exists (select 1 from assign a where a.release_id = r.id);

analyze assign;

-- MusicBrainz release linked to each Discogs release (lowest id if several)
create temp table mbrel on commit drop as
select x.discogs_id as release_id, min(x.mb_id) as mb_id
  from musicbrainz.discogs_xref x
 where x.mb_entity = 'release' and x.discogs_entity = 'release'
 group by 1;
create index on mbrel (release_id);
analyze mbrel;

-- pressings
truncate catalog.pressing, catalog.album, catalog.album_isrc, catalog.album_spotify_id, catalog.artist, catalog.label;
insert into catalog.pressing (
    release_id, album_id, album_link, album_confidence, album_reason,
    artist, title, country, year, released, labels, label_ids, catnos, descriptions,
    format_text, plants, has_barcode, runout_count, mb_release, mb_release_source
)
select a.release_id, a.album_id, a.link, a.confidence, a.reason,
       (select regexp_replace(string_agg(coalesce(ra.anv, ra.name) || coalesce(' ' || nullif(ra.join_text, ',') || ' ',
                 case when ra.join_text = ',' then ', ' else '' end), '' order by ra.position), '[\s,]+$', '')
          from discogs.release_artist ra where ra.release_id = r.id),
       r.title, r.country,
       case when r.released ~ '^\d{4}' and left(r.released, 4)::int between 1880 and 2100
            then left(r.released, 4)::smallint end,
       r.released,
       array(select l.name from discogs.release_label l where l.release_id = r.id order by l.position),
       array(select l.label_id from discogs.release_label l where l.release_id = r.id order by l.position),
       array(select l.catno from discogs.release_label l where l.release_id = r.id order by l.position),
       array(select distinct d from discogs.release_format f, unnest(f.descriptions) d where f.release_id = r.id),
       (select string_agg(f.text, '; ' order by f.position) from discogs.release_format f
         where f.release_id = r.id and f.text is not null),
       array(select distinct c.name from discogs.release_company c
              where c.release_id = r.id and c.entity_type_name = 'Pressed By'),
       exists (select 1 from discogs.release_identifier i where i.release_id = r.id and i.type = 'Barcode'),
       (select count(*) from discogs.release_identifier i where i.release_id = r.id and i.type = 'Matrix / Runout'),
       (select mr.gid from mbrel m join musicbrainz.release mr on mr.id = m.mb_id where m.release_id = r.id),
       case when exists (select 1 from mbrel m where m.release_id = r.id) then 'musicbrainz' end
  from assign a join discogs.release r on r.id = a.release_id;
analyze catalog.pressing;

-- albums: master-based. Only keep Discogs's main_release_id if it is actually a vinyl pressing
-- in catalog.pressing; otherwise pick the best vinyl pressing for this album so /v1/albums/{id}
-- never points main_release at a non-vinyl 404.
insert into catalog.album (id, kind, discogs_master_id, title, artist, artist_ids, year, genres, styles,
                           main_release_id, vinyl_versions, search_text)
select 'm' || m.id, 'discogs_master', m.id, m.title, ma.artist, coalesce(ma.ids, '{}'), m.year, m.genres, m.styles,
       coalesce(
           (select pr.release_id from catalog.pressing pr where pr.release_id = m.main_release_id),
           (select pr.release_id from catalog.pressing pr
             where pr.album_id = 'm' || m.id
             order by exists (select 1 from discogs.release_track rt where rt.release_id = pr.release_id) desc,
                      (pr.mb_release is not null) desc,
                      pr.year nulls last,
                      pr.release_id
             limit 1)
       ),
       p.n, lower(regexp_replace(coalesce(ma.artist, ''), '\s+\(\d{1,3}\)(?=$|\s*[,&/+;])', '', 'g') || ' ' || m.title)
  from discogs.master m
  join (select album_id, count(*) n from catalog.pressing where album_id like 'm%' group by 1) p on p.album_id = 'm' || m.id
  left join lateral (
       select regexp_replace(string_agg(coalesce(a.anv, a.name) || coalesce(' ' || nullif(a.join_text, ',') || ' ',
                case when a.join_text = ',' then ', ' else '' end), '' order by a.position), '[\s,]+$', '') as artist,
              array_agg(a.artist_id order by a.position) filter (where a.artist_id is not null) as ids
         from discogs.master_artist a where a.master_id = m.id) ma on true;

-- albums: our groups and single releases (title/artist/genres from the lowest release id)
insert into catalog.album (id, kind, title, artist, artist_ids, year, genres, styles, main_release_id,
                           vinyl_versions, search_text)
select g.album_id, case when g.album_id like 'g%' then 'grouped' else 'single' end,
       p.title, p.artist,
       array(select ra.artist_id from discogs.release_artist ra where ra.release_id = g.first_id and ra.artist_id is not null order by ra.position),
       g.year, r.genres, r.styles, g.first_id, g.n,
       lower(regexp_replace(coalesce(p.artist, ''), '\s+\(\d{1,3}\)(?=$|\s*[,&/+;])', '', 'g') || ' ' || p.title)
  from (select album_id, min(release_id) as first_id, min(year) as year, count(*) as n
          from catalog.pressing where album_id not like 'm%' group by 1) g
  join catalog.pressing p on p.release_id = g.first_id
  join discogs.release r on r.id = g.first_id;

-- MusicBrainz release group: MusicBrainz's own master link, then Wikidata, then a member release
update catalog.album a set mb_release_group = rg.gid, mb_release_group_source = 'musicbrainz'
  from (select distinct on (x.discogs_id) x.discogs_id, rg.gid
          from musicbrainz.discogs_xref x join musicbrainz.release_group rg on rg.id = x.mb_id
         where x.mb_entity = 'release_group' and x.discogs_entity = 'master'
         order by x.discogs_id, rg.id) rg
 where a.discogs_master_id = rg.discogs_id;

update catalog.album a set mb_release_group = w.mbid::uuid, mb_release_group_source = 'wikidata'
  from (select distinct on (d.id) d.id::bigint as master_id, m.id as mbid
          from wikidata.xref d join wikidata.xref m on m.qid = d.qid and m.id_type = 'mb_release_group'
         where d.id_type = 'discogs_master' and d.id ~ '^\d+$'
           and m.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         order by d.id, m.id) w
 where a.discogs_master_id = w.master_id and a.mb_release_group is null;

update catalog.album a set mb_release_group = s.gid, mb_release_group_source = 'member_release'
  from (select distinct on (p.album_id) p.album_id, rg.gid
          from catalog.pressing p
          join musicbrainz.release mr on mr.gid = p.mb_release
          join musicbrainz.release_group rg on rg.id = mr.release_group
         where p.mb_release is not null
         group by p.album_id, rg.gid
         order by p.album_id, count(*) desc) s
 where a.id = s.album_id and a.mb_release_group is null;

-- Rule 4: barcode cross-match between Discogs vinyl pressings and MusicBrainz releases
create temp table mb_bc on commit drop as
select ltrim(barcode_normalized, '0') as bkey, release_group, count(*) as n
  from musicbrainz.release
 where barcode_normalized is not null and length(ltrim(barcode_normalized, '0')) >= 8
 group by 1, 2;
create index on mb_bc (bkey);
analyze mb_bc;

update catalog.album a set mb_release_group = b.gid, mb_release_group_source = 'barcode'
  from (select distinct on (p.album_id) p.album_id, rg.gid
          from catalog.pressing p
          join catalog.album al on al.id = p.album_id and al.mb_release_group is null
          join discogs.release_identifier ri
            on ri.release_id = p.release_id and ri.type = 'Barcode'
           and ri.value_normalized is not null and length(ltrim(ri.value_normalized, '0')) >= 8
          join mb_bc m on m.bkey = ltrim(ri.value_normalized, '0')
          join musicbrainz.release_group rg on rg.id = m.release_group
         group by p.album_id, rg.gid, rg.type, rg.id
         order by p.album_id, sum(m.n) desc, (rg.type = 1) desc, rg.id) b
 where a.id = b.album_id and a.mb_release_group is null;

-- Rule 5: exact normalized (artist, title) match to MusicBrainz release_group for remaining unlinked albums
create temp table mb_rg_front on commit drop as
select distinct mr.release_group as rg_id
  from musicbrainz.release mr
  join cover_art_archive.cover_art ca on ca.release = mr.id
  join cover_art_archive.cover_art_type t on t.id = ca.id and t.type_id = 1;
create index on mb_rg_front (rg_id);

create temp table mb_rg_key on commit drop as
select distinct on (akey, tkey)
       discogs.norm_code(ac.name) as akey,
       discogs.norm_code(rg.name) as tkey,
       rg.gid
  from musicbrainz.release_group rg
  join musicbrainz.artist_credit ac on ac.id = rg.artist_credit
  left join mb_rg_front f on f.rg_id = rg.id
 where ac.name is not null and rg.name is not null
   and lower(ac.name) not in ('various artists', 'unknown', '[unknown]')
   and length(discogs.norm_code(ac.name)) >= 2
   and length(discogs.norm_code(rg.name)) >= 2
 order by akey, tkey, (rg.type = 1) desc, (f.rg_id is not null) desc, rg.id;
create index on mb_rg_key (akey, tkey);
analyze mb_rg_key;

update catalog.album a set mb_release_group = k.gid, mb_release_group_source = 'artist_title'
  from (select al.id, mk.gid
          from catalog.album al
          join mb_rg_key mk
            on mk.akey = discogs.norm_code(regexp_replace(al.artist, '\s+\(\d{1,3}\)(?=$|\s*[,&/+;])', '', 'g'))
           and mk.tkey = discogs.norm_code(al.title)
         where al.mb_release_group is null
           and al.artist is not null
           and lower(al.artist) not in ('various', 'unknown artist')) k
 where a.id = k.id and a.mb_release_group is null;

-- Rule 5b: accent/article/ampersand-normalized (artist, title) match guarded by release year (+/- 2y)
create temp table mb_rg_year on commit drop as
select mr.release_group as rg_id, min(rc.date_year) as yr
  from musicbrainz.release mr
  join musicbrainz.release_country rc on rc.release = mr.id
 where rc.date_year between 1880 and 2100
 group by 1;
create index on mb_rg_year (rg_id);

create temp table mb_rg_fuzzy on commit drop as
select distinct on (akey, tkey)
       discogs.norm_fuzzy(ac.name) as akey,
       discogs.norm_fuzzy(rg.name) as tkey,
       rg.gid,
       y.yr
  from musicbrainz.release_group rg
  join musicbrainz.artist_credit ac on ac.id = rg.artist_credit
  left join mb_rg_front f on f.rg_id = rg.id
  left join mb_rg_year y on y.rg_id = rg.id
 where ac.name is not null and rg.name is not null
   and lower(ac.name) not in ('various artists', 'unknown', '[unknown]')
   and length(coalesce(discogs.norm_fuzzy(ac.name), '')) >= 3
   and length(coalesce(discogs.norm_fuzzy(rg.name), '')) >= 3
 order by akey, tkey, (rg.type = 1) desc, (f.rg_id is not null) desc, rg.id;
create index on mb_rg_fuzzy (akey, tkey);
analyze mb_rg_fuzzy;

update catalog.album a set mb_release_group = k.gid, mb_release_group_source = 'artist_title_fuzzy'
  from (select al.id, mf.gid
          from catalog.album al
          join mb_rg_fuzzy mf
            on mf.akey = discogs.norm_fuzzy(regexp_replace(al.artist, '\s+\(\d{1,3}\)(?=$|\s*[,&/+;])', '', 'g'))
           and mf.tkey = discogs.norm_fuzzy(al.title)
         where al.mb_release_group is null
           and al.artist is not null
           and lower(al.artist) not in ('various', 'unknown artist')
           and (al.year is null or mf.yr is null or abs(al.year - mf.yr) <= 2)) k
 where a.id = k.id and a.mb_release_group is null;

-- Release type classification ('album' | 'single' | 'ep' | 'other'):
-- Prefer MusicBrainz release_group.type (1=Album, 2=Single, 3=EP), with Discogs main pressing
-- format descriptions as a tie-breaker/fallback when MusicBrainz type is missing or ambiguous.
update catalog.album a
   set release_type = coalesce(
         case
           when rg.type = 2 then 'single'
           when rg.type = 3 then 'ep'
           when rg.type = 1 and p.descriptions && ARRAY['Single', 'Maxi-Single', '7"']
                and not (coalesce(p.descriptions, '{}') && ARRAY['Album', 'LP']) then 'single'
           when rg.type = 1 then 'album'
           when p.descriptions && ARRAY['Album', 'LP'] then 'album'
           when p.descriptions && ARRAY['EP', 'Mini-Album'] then 'ep'
           when p.descriptions && ARRAY['Single', 'Maxi-Single', '7"', '12"', '10"'] then 'single'
           else 'other'
         end,
         'other'
       )
  from catalog.album al
  left join musicbrainz.release_group rg on rg.gid = al.mb_release_group
  left join catalog.pressing p on p.release_id = al.main_release_id
 where a.id = al.id;

-- Strict Option A pressing-level MusicBrainz linking (vinyl MB releases inside linked release_groups)
create temp table mb_vinyl_rel on commit drop as
select r.id as mb_id,
       r.gid,
       rg.gid as rg_gid,
       nullif(ltrim(r.barcode_normalized, '0'), '') as bkey,
       r.status,
       array(
         select distinct v from (
           select lower(a.name) as v
             from musicbrainz.release_country rc
             join musicbrainz.area a on a.id = rc.country
            where rc.release = r.id
           union all
           select case when lower(iso.code) = 'gb' then 'uk' else lower(iso.code) end as v
             from musicbrainz.release_country rc
             join musicbrainz.iso_3166_1 iso on iso.area = rc.country
            where rc.release = r.id
         ) s where v is not null
       ) as countries
  from musicbrainz.release r
  join musicbrainz.release_group rg on rg.id = r.release_group
 where exists (
         select 1 from musicbrainz.medium m
          where m.release = r.id and m.format in (7, 29, 30, 31, 48, 52, 81, 207)
       )
   and exists (select 1 from catalog.album al where al.mb_release_group = rg.gid);
create index on mb_vinyl_rel (rg_gid, bkey) where bkey is not null;
create index on mb_vinyl_rel (mb_id);
analyze mb_vinyl_rel;

-- Pass 2: link unlinked vinyl pressings by exact normalized barcode inside the same release_group
update catalog.pressing p
   set mb_release = m.gid, mb_release_source = 'barcode'
  from (select distinct on (pr.release_id) pr.release_id, vr.gid
          from catalog.pressing pr
          join catalog.album al on al.id = pr.album_id and al.mb_release_group is not null
          join discogs.release_identifier ri
            on ri.release_id = pr.release_id and ri.type = 'Barcode'
           and ri.value_normalized is not null and length(ltrim(ri.value_normalized, '0')) >= 8
          join mb_vinyl_rel vr
            on vr.rg_gid = al.mb_release_group
           and vr.bkey = ltrim(ri.value_normalized, '0')
         where pr.mb_release is null
         order by pr.release_id,
                  (pr.country is not null and lower(pr.country) = any(vr.countries)) desc,
                  (vr.status = 1) desc,
                  vr.mb_id) m
 where p.release_id = m.release_id and p.mb_release is null;

-- Pass 3: link remaining unlinked vinyl pressings by catalog number (+ country agreement or unique catno in RG)
create temp table mb_vinyl_catno on commit drop as
select vr.rg_gid,
       rl.catalog_number_normalized as ckey,
       vr.gid,
       vr.mb_id,
       vr.status,
       vr.countries,
       count(*) over (partition by vr.rg_gid, rl.catalog_number_normalized) as rg_catno_cnt
  from mb_vinyl_rel vr
  join musicbrainz.release_label rl on rl.release = vr.mb_id
 where rl.catalog_number_normalized is not null
   and length(rl.catalog_number_normalized) >= 4;
create index on mb_vinyl_catno (rg_gid, ckey);
analyze mb_vinyl_catno;

update catalog.pressing p
   set mb_release = m.gid, mb_release_source = 'catno'
  from (select distinct on (pr.release_id) pr.release_id, vc.gid
          from catalog.pressing pr
          join catalog.album al on al.id = pr.album_id and al.mb_release_group is not null
          cross join lateral unnest(pr.catnos) as c(raw_catno)
          join mb_vinyl_catno vc
            on vc.rg_gid = al.mb_release_group
           and vc.ckey = discogs.norm_code(c.raw_catno)
         where pr.mb_release is null
           and c.raw_catno is not null
           and length(discogs.norm_code(c.raw_catno)) >= 4
           and (vc.rg_catno_cnt = 1 or (pr.country is not null and lower(pr.country) = any(vc.countries)))
         order by pr.release_id,
                  (pr.country is not null and lower(pr.country) = any(vc.countries)) desc,
                  (vc.status = 1) desc,
                  vc.mb_id) m
 where p.release_id = m.release_id and p.mb_release is null;

-- Backfill has_barcode flag for Discogs pressings whose linked MB vinyl release carries a barcode
update catalog.pressing p
   set has_barcode = true
  from musicbrainz.release mr
 where p.mb_release = mr.gid
   and not p.has_barcode
   and mr.barcode_normalized is not null
   and length(ltrim(mr.barcode_normalized, '0')) >= 8;

-- Wikidata item, genres and Wikipedia link for master albums
update catalog.album a set wikidata_qid = w.qid, enwiki_url = w.enwiki_url, wikidata_genres = w.genres
  from (select distinct on (c.value) c.value::bigint as master_id, i.qid, i.enwiki_url,
               array(select g.value_label from wikidata.claim g
                      where g.qid = i.qid and g.property = 'P136' and g.value_label is not null order by 1) as genres
          from wikidata.claim c join wikidata.item i on i.qid = c.qid
         where c.property = 'P1954' and c.value ~ '^\d+$'
         order by c.value, i.enwiki_url is null, i.qid) w
 where a.discogs_master_id = w.master_id;

-- Cover for the album card: a front image from the main release if it has one,
-- else from the member pressing with the most images
update catalog.album a set cover_mb_release = c.gid, cover_image_id = c.image_id
  from (select distinct on (p.album_id) p.album_id, mr.gid, ca.id as image_id
          from catalog.pressing p
          join catalog.album al on al.id = p.album_id
          join musicbrainz.release mr on mr.gid = p.mb_release
          join cover_art_archive.cover_art ca on ca.release = mr.id
          join cover_art_archive.cover_art_type t on t.id = ca.id and t.type_id = 1
         where p.mb_release is not null
         order by p.album_id, (p.release_id = al.main_release_id) desc,
                  (select count(*) from cover_art_archive.cover_art c2 where c2.release = mr.id) desc,
                  ca.ordering) c
 where a.id = c.album_id;

-- Cover fallback: verified Front image from any release in the album's MusicBrainz release_group
-- (preferring cover_art_archive.release_group_cover_art canonical release, then official status).
create temp table rg_best_cover on commit drop as
select distinct on (rg.gid)
       rg.gid as rg_gid,
       mr.gid as release_gid,
       ca.id as image_id
  from musicbrainz.release_group rg
  join musicbrainz.release mr on mr.release_group = rg.id
  join cover_art_archive.cover_art ca on ca.release = mr.id
  join cover_art_archive.cover_art_type t on t.id = ca.id and t.type_id = 1
  left join cover_art_archive.release_group_cover_art rgca
    on rgca.release_group = rg.id and rgca.release = mr.id
 order by rg.gid,
          (rgca.release is not null) desc,
          (mr.status = 1) desc,
          (ca.thumb_500_filesize is not null) desc,
          ca.ordering,
          ca.id;
create index on rg_best_cover (rg_gid);
analyze rg_best_cover;

update catalog.album a set cover_mb_release = c.release_gid, cover_image_id = c.image_id
  from rg_best_cover c
 where a.mb_release_group = c.rg_gid
   and a.cover_image_id is null;

-- Compact vinyl-only ISRC -> catalog.album bridge (100% guaranteed vinyl albums via catalog.album)
insert into catalog.album_isrc (isrc, album_id, recording_gid, track_title)
select distinct on (upper(trim(i.isrc)), al.id)
       upper(trim(i.isrc)) as isrc,
       al.id as album_id,
       rec.gid as recording_gid,
       rec.name as track_title
  from musicbrainz.isrc i
  join musicbrainz.recording rec on rec.id = i.recording
  join musicbrainz.track tr on tr.recording = rec.id
  join musicbrainz.medium med on med.id = tr.medium
  join musicbrainz.release mr on mr.id = med.release
  join musicbrainz.release_group rg on rg.id = mr.release_group
  join catalog.album al on al.mb_release_group = rg.gid
 order by upper(trim(i.isrc)), al.id,
          (med.format in (7, 29, 30, 31, 48, 52, 81, 207)) desc,
          (mr.status = 1) desc,
          i.id;

-- Compact vinyl-only Spotify album ID -> catalog.album bridge from MusicBrainz CC0 URL relationships
with sp_urls as (
    select u.id as url_id,
           (regexp_match(u.url, '^https?://(?:open|play)\.spotify\.com/album/([A-Za-z0-9]{22})(?:[/?#]|$)'))[1] as spotify_id
      from musicbrainz.url u
     where u.url like '%spotify.com/album/%'
),
sp_links as (
    select su.spotify_id, al.id as album_id, 'release_group_url' as source, 1 as prio
      from sp_urls su
      join musicbrainz.l_release_group_url l on l.entity1 = su.url_id
      join musicbrainz.release_group rg on rg.id = l.entity0
      join catalog.album al on al.mb_release_group = rg.gid
     where su.spotify_id is not null
    union all
    select su.spotify_id, al.id as album_id, 'release_url' as source, 2 as prio
      from sp_urls su
      join musicbrainz.l_release_url l on l.entity1 = su.url_id
      join musicbrainz.release mr on mr.id = l.entity0
      join musicbrainz.release_group rg on rg.id = mr.release_group
      join catalog.album al on al.mb_release_group = rg.gid
     where su.spotify_id is not null
    union all
    select su.spotify_id, p.album_id, 'release_url' as source, 3 as prio
      from sp_urls su
      join musicbrainz.l_release_url l on l.entity1 = su.url_id
      join musicbrainz.release mr on mr.id = l.entity0
      join catalog.pressing p on p.mb_release = mr.gid
     where su.spotify_id is not null
)
insert into catalog.album_spotify_id (spotify_id, album_id, source)
select distinct on (spotify_id, album_id)
       spotify_id, album_id, source
  from sp_links
 order by spotify_id, album_id, prio;

-- Compact vinyl-only artists (only artists appearing on at least one vinyl album)
with artist_stats as (
    select aid as id,
           count(distinct a.id)::int as album_count,
           coalesce(sum(a.vinyl_versions), 0)::int as pressing_count
      from catalog.album a,
           lateral unnest(a.artist_ids) as aid
     group by aid
)
insert into catalog.artist (id, name, name_clean, album_count, pressing_count, urls, search_text)
select s.id,
       da.name,
       coalesce(nullif(btrim(regexp_replace(da.name, '\s+\(\d{1,3}\)(?=$|\s*[,&/+;])', '', 'g')), ''), da.name) as name_clean,
       s.album_count,
       s.pressing_count,
       da.urls,
       lower(coalesce(nullif(btrim(regexp_replace(da.name, '\s+\(\d{1,3}\)(?=$|\s*[,&/+;])', '', 'g')), ''), da.name))
  from artist_stats s
  join discogs.artist da on da.id = s.id;

-- Compact vinyl-only labels (only labels appearing on at least one vinyl pressing)
with label_stats as (
    select rl.label_id as id,
           count(distinct rl.release_id)::int as pressing_count
      from discogs.release_label rl
      join catalog.pressing p on p.release_id = rl.release_id
     where rl.label_id is not null
     group by rl.label_id
)
insert into catalog.label (id, name, name_clean, parent_label_id, parent_label_name, pressing_count, urls, search_text)
select s.id,
       dl.name,
       coalesce(nullif(btrim(regexp_replace(dl.name, '\s+\(\d{1,3}\)(?=$|\s*[,&/+;])', '', 'g')), ''), dl.name) as name_clean,
       dl.parent_label_id,
       dl.parent_label_name,
       s.pressing_count,
       dl.urls,
       lower(coalesce(nullif(btrim(regexp_replace(dl.name, '\s+\(\d{1,3}\)(?=$|\s*[,&/+;])', '', 'g')), ''), dl.name))
  from label_stats s
  join discogs.label dl on dl.id = s.id;

analyze catalog.pressing;
analyze catalog.album;
analyze catalog.album_isrc;
analyze catalog.album_spotify_id;
analyze catalog.artist;
analyze catalog.label;
