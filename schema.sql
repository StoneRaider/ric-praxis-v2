CREATE TABLE IF NOT EXISTS users(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE, name text NOT NULL,
 password_hash text, role text NOT NULL DEFAULT 'member' CHECK(role IN ('mod','member')),
 issuer text, subject text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(issuer,subject)
);
CREATE TABLE IF NOT EXISTS sessions(
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS initiatives(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), author uuid NOT NULL REFERENCES users,
 title text NOT NULL, topic text NOT NULL, description text NOT NULL,
 phase text NOT NULL DEFAULT 'pending' CHECK(phase IN ('pending','support','debate','vote','closed','rejected')),
 created_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL DEFAULT '',
 history jsonb NOT NULL DEFAULT jsonb_build_array(jsonb_build_object('phase','pending','date',now())),
 result jsonb
);
CREATE INDEX IF NOT EXISTS recent ON initiatives(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS filter_phase ON initiatives(phase,created_at DESC,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS published_titles ON initiatives(lower(title)) WHERE phase NOT IN ('pending','rejected');
CREATE UNIQUE INDEX IF NOT EXISTS own_pending ON initiatives(author,lower(title)) WHERE phase='pending';
CREATE TABLE IF NOT EXISTS supports(
 proposal uuid REFERENCES initiatives, participant uuid REFERENCES users, PRIMARY KEY(proposal,participant)
);
CREATE TABLE IF NOT EXISTS arguments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), proposal uuid NOT NULL REFERENCES initiatives,
 author uuid NOT NULL REFERENCES users, side text NOT NULL CHECK(side IN ('pour','contre')),
 content text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), score int NOT NULL DEFAULT 0 CHECK(score>=0)
);
CREATE INDEX IF NOT EXISTS ranked ON arguments(proposal,score DESC,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS distinct_arguments ON arguments(proposal,md5(lower(content)));
CREATE TABLE IF NOT EXISTS points(
 arg uuid REFERENCES arguments, participant uuid REFERENCES users, PRIMARY KEY(arg,participant)
);
CREATE TABLE IF NOT EXISTS attendance(
 proposal uuid REFERENCES initiatives, participant uuid REFERENCES users, PRIMARY KEY(proposal,participant)
);
CREATE TABLE IF NOT EXISTS ballots(
 proposal uuid NOT NULL REFERENCES initiatives, choice text NOT NULL CHECK(choice IN ('oui','non','blanc'))
);
CREATE INDEX IF NOT EXISTS count_choices ON ballots(proposal,choice);
CREATE TABLE IF NOT EXISTS counters(
 proposal uuid REFERENCES initiatives, bucket int, n bigint NOT NULL, PRIMARY KEY(proposal,bucket)
);
