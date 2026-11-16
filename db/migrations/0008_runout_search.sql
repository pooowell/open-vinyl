-- 0008: fast partial matching on runout etchings.
-- Users type fragments ("SMAS 1 11163 F2"); comparing normalized text (letters and
-- digits only, uppercase) with a trigram index makes "contains" queries fast.
create index release_identifier_runout_norm_trgm
    on discogs.release_identifier using gin (value_normalized gin_trgm_ops)
 where type = 'Matrix / Runout';
