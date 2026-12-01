CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    status TEXT NOT NULL CHECK (status IN ('recording', 'complete')),
    source TEXT NOT NULL CHECK (source IN ('simulation', 'xsens-dot')),
    schema_version INTEGER NOT NULL,
    measurement_semantics_json TEXT NOT NULL,
    metadata_json TEXT NOT NULL,
    sample_count INTEGER NOT NULL DEFAULT 0 CHECK (sample_count >= 0),
    expected_sample_count INTEGER CHECK (
        expected_sample_count IS NULL OR expected_sample_count >= 0
    )
);

CREATE TABLE batches (
    session_id TEXT NOT NULL REFERENCES sessions(id),
    batch_id TEXT NOT NULL,
    payload_sha256 TEXT NOT NULL,
    first_index INTEGER NOT NULL,
    last_index INTEGER NOT NULL,
    sample_count INTEGER NOT NULL CHECK (sample_count > 0),
    gaps_json TEXT NOT NULL,
    accepted_at TEXT NOT NULL,
    PRIMARY KEY (session_id, batch_id)
);

CREATE TABLE samples (
    session_id TEXT NOT NULL REFERENCES sessions(id),
    sample_index INTEGER NOT NULL CHECK (sample_index >= 0),
    batch_id TEXT NOT NULL,
    received_at TEXT NOT NULL,
    device_timestamp_json TEXT NOT NULL,
    elapsed_ms REAL,
    acceleration_json TEXT NOT NULL,
    gyroscope_json TEXT NOT NULL,
    packet_metadata_json TEXT,
    PRIMARY KEY (session_id, sample_index),
    FOREIGN KEY (session_id, batch_id) REFERENCES batches(session_id, batch_id)
        DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX samples_by_session_and_index
    ON samples(session_id, sample_index);
