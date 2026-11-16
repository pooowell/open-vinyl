-- 0006: Wikidata items that carry a Discogs ID (CC0), pulled with SPARQL.
--
-- item  = one Wikidata entity (album, artist, label, ...) with its English label,
--         description and English Wikipedia link (linked, never copied: CC BY-SA).
-- claim = selected statements about it, one row per (item, property, value).
--         Includes the ID properties that tie Wikidata to Discogs and MusicBrainz.

create schema wikidata;

create table wikidata.item (
    qid             text primary key,           -- 'Q123'
    discogs_kind    text not null,              -- release | master | artist | label (why we pulled it)
    label_en        text,
    description_en  text,
    enwiki_url      text,
    pulled_on       date not null
);

create table wikidata.claim (
    qid          text not null,
    property     text not null,                 -- 'P1954'
    value        text not null,                 -- QID, external ID, date or string
    value_label  text,                          -- English label when value is an item
    primary key (qid, property, value)
);
create index on wikidata.claim (property, value);

-- Discogs and MusicBrainz IDs per Wikidata item, in one place.
create view wikidata.xref as
select qid,
       case property
         when 'P2206' then 'discogs_release' when 'P1954' then 'discogs_master'
         when 'P1953' then 'discogs_artist'  when 'P1955' then 'discogs_label'
         when 'P5813' then 'mb_release'      when 'P436'  then 'mb_release_group'
         when 'P434'  then 'mb_artist'       when 'P966'  then 'mb_label'
       end as id_type,
       value as id
  from wikidata.claim
 where property in ('P2206','P1954','P1953','P1955','P5813','P436','P434','P966');
