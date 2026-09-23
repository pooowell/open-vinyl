CREATE TABLE IF NOT EXISTS vinyl_profiles (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 data jsonb NOT NULL DEFAULT '{}',
 version integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO vinyl_profiles(user_id) SELECT id FROM "user" ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS vinyl_follows (
 follower_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 followed_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(follower_id, followed_id), CHECK(follower_id <> followed_id)
);
CREATE INDEX IF NOT EXISTS vinyl_followed ON vinyl_follows(followed_id);
CREATE TABLE IF NOT EXISTS vinyl_blocks (
 blocker_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 blocked_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 PRIMARY KEY(blocker_id, blocked_id), CHECK(blocker_id <> blocked_id)
);
ALTER TABLE vinyl_records ADD COLUMN IF NOT EXISTS social_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS vinyl_record_social_id ON vinyl_records(social_id);
CREATE TABLE IF NOT EXISTS vinyl_activity (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 record_id uuid NOT NULL REFERENCES vinyl_records(social_id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('added','review')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,record_id,kind)
);
CREATE INDEX IF NOT EXISTS vinyl_activity_created ON vinyl_activity(created_at DESC);
CREATE TABLE IF NOT EXISTS vinyl_profile_media (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('avatar','turntable','speakers')),
 bytes bytea NOT NULL CHECK(octet_length(bytes) <= 750000),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,kind)
);
CREATE TABLE IF NOT EXISTS vinyl_artwork_cache (
 key text PRIMARY KEY, data jsonb, checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION vinyl_publish_activity() RETURNS trigger AS $$
DECLARE prior jsonb := CASE WHEN TG_OP='UPDATE' THEN OLD.data ELSE '{}'::jsonb END;
BEGIN
 IF NEW.data->>'owned' <> 'true' AND NEW.data->>'wanted' <> 'true' THEN
   DELETE FROM vinyl_activity WHERE record_id=NEW.social_id;
   RETURN NEW;
 END IF;
 IF NEW.data->>'owned' <> 'true' THEN DELETE FROM vinyl_activity WHERE record_id=NEW.social_id AND kind='added'; END IF;
 IF coalesce(NEW.data->>'publicReview','')='' AND coalesce((NEW.data->>'rating')::integer,0)=0 THEN
   DELETE FROM vinyl_activity WHERE record_id=NEW.social_id AND kind='review';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM vinyl_profiles WHERE user_id=NEW.user_id AND data->>'visibility'='public') THEN RETURN NEW; END IF;
 IF NEW.data->>'owned'='true' AND coalesce(prior->>'owned','false')<>'true' AND NEW.data->>'shareActivity'='true'
 AND EXISTS(SELECT 1 FROM vinyl_profiles WHERE user_id=NEW.user_id AND coalesce(data->>'shareAdds','true')='true') THEN
   INSERT INTO vinyl_activity(user_id,record_id,kind) VALUES(NEW.user_id,NEW.social_id,'added') ON CONFLICT DO NOTHING;
   RETURN NEW;
 END IF;
 IF NEW.data->>'shareActivity'='true' AND (coalesce(NEW.data->>'publicReview','')<>'' OR coalesce((NEW.data->>'rating')::integer,0)>0)
 AND (coalesce(NEW.data->>'publicReview','') IS DISTINCT FROM coalesce(prior->>'publicReview','') OR coalesce(NEW.data->>'rating','0') IS DISTINCT FROM coalesce(prior->>'rating','0')) THEN
   INSERT INTO vinyl_activity(user_id,record_id,kind) VALUES(NEW.user_id,NEW.social_id,'review') ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS vinyl_record_activity ON vinyl_records;
CREATE TRIGGER vinyl_record_activity AFTER INSERT OR UPDATE ON vinyl_records FOR EACH ROW EXECUTE FUNCTION vinyl_publish_activity();
