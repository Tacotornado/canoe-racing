CREATE TABLE athletes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    created_at TEXT NOT NULL
);

ALTER TABLE sessions
    ADD COLUMN athlete_id TEXT REFERENCES athletes(id);

ALTER TABLE sessions
    ADD COLUMN note TEXT NOT NULL DEFAULT '';

CREATE INDEX sessions_by_athlete_and_completion
    ON sessions(athlete_id, completed_at);
