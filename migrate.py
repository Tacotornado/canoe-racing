import os
import sqlite3
from pathlib import Path


ROOT = Path(__file__).resolve().parent
MIGRATIONS = ROOT / "migrations"
DATABASE_PATH = Path(
    os.environ.get("DATABASE_PATH", str(ROOT / "data" / "captures.sqlite3"))
)


def migrate(database_path=DATABASE_PATH, migrations_directory=MIGRATIONS):
    database_path = Path(database_path)
    database_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(str(database_path))
    try:
        connection.execute("PRAGMA journal_mode = WAL")
        connection.execute("PRAGMA synchronous = FULL")
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                filename TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL
            )
            """
        )
        for migration_path in sorted(Path(migrations_directory).glob("*.sql")):
            applied = connection.execute(
                "SELECT 1 FROM schema_migrations WHERE filename = ?",
                (migration_path.name,),
            ).fetchone()
            if applied:
                continue
            try:
                connection.executescript(
                    "BEGIN IMMEDIATE;\n" + migration_path.read_text(encoding="utf-8")
                )
                connection.execute(
                    "INSERT INTO schema_migrations (filename, applied_at) "
                    "VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                    (migration_path.name,),
                )
                connection.commit()
            except Exception:
                connection.rollback()
                raise
    finally:
        connection.close()


if __name__ == "__main__":
    migrate()
    print(f"Database migrations applied: {DATABASE_PATH}")
