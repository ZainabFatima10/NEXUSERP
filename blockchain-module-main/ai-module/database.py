"""
NEXUS ERP — Database module
PostgreSQL via SQLAlchemy (async-ready sync wrapper for FastAPI)
"""
import os
from contextlib import contextmanager
from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, Session
from sqlalchemy.pool import QueuePool

load_dotenv()

DB_HOST     = os.getenv("DB_HOST", "localhost")
DB_PORT     = os.getenv("DB_PORT", "5432")
DB_NAME     = os.getenv("DB_NAME", "nexus_erp")
DB_USER     = os.getenv("DB_USER", "nexus_user")
DB_PASSWORD = os.getenv("DB_PASSWORD", "nexus_pass")

# SSL modes that mean "encrypt the connection" in libpq terms.
_SSL_MODES = {"require", "verify-ca", "verify-full"}


def _build_url_and_args():
    """
    Hosted Postgres (Neon, Supabase, Render) hands out one connection string,
    e.g. postgresql://user:pass@host/db?sslmode=require. When DATABASE_URL is
    set it wins over the DB_* variables. pg8000 doesn't understand libpq query
    options like sslmode/channel_binding, so they're stripped here and turned
    into an ssl_context instead. DB_SSLMODE=require does the same for DB_*.
    """
    from sqlalchemy.engine import make_url

    raw = os.getenv("DATABASE_URL", "").strip()
    if raw:
        url = make_url(raw).set(drivername="postgresql+pg8000")
        sslmode = (url.query.get("sslmode") or os.getenv("DB_SSLMODE", "")).lower()
        url = url.set(query={})
    else:
        url = make_url(
            f"postgresql+pg8000://{DB_USER}:{DB_PASSWORD}"
            f"@{DB_HOST}:{DB_PORT}/{DB_NAME}"
        )
        sslmode = os.getenv("DB_SSLMODE", "").lower()

    connect_args = {}
    if sslmode in _SSL_MODES:
        import ssl
        connect_args["ssl_context"] = ssl.create_default_context()
    return url, connect_args


DATABASE_URL, _CONNECT_ARGS = _build_url_and_args()

engine = create_engine(
    DATABASE_URL,
    poolclass=QueuePool,
    # Free hosted tiers cap connections; override with DB_POOL_SIZE/DB_MAX_OVERFLOW.
    pool_size=int(os.getenv("DB_POOL_SIZE", "10")),
    max_overflow=int(os.getenv("DB_MAX_OVERFLOW", "20")),
    pool_pre_ping=True,         # reconnect on stale connections
    pool_recycle=300,           # hosted Postgres drops idle connections
    connect_args=_CONNECT_ARGS,
    echo=False,
)

SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False)


def get_db() -> Session:
    """FastAPI dependency — yields a DB session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def db_session():
    """Context manager for use outside FastAPI DI (scripts, engines)."""
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def _apply_sql_file(conn, sql_path) -> None:
    with open(sql_path) as f:
        sql = f.read()
    # Execute statement-by-statement to avoid multi-statement issues
    for statement in sql.split(";"):
        stmt = statement.strip()
        if stmt:
            try:
                conn.execute(text(stmt))
            except Exception as e:
                # Skip "already exists" / already-applied errors on re-run
                if "already exists" not in str(e).lower():
                    raise


def run_schema(sql_path: str = None):
    """
    Run the base schema, then every numbered migration file (NNN_*.sql,
    NNN > 001) in ascending order. Every migration is written to be
    idempotent (IF NOT EXISTS / ON CONFLICT / DROP-then-ADD constraint),
    so re-running this on every startup is safe.
    """
    import pathlib
    here = pathlib.Path(__file__).parent
    base = pathlib.Path(sql_path) if sql_path else (here / "001_schema.sql")

    migrations = sorted(
        p for p in here.glob("[0-9][0-9][0-9]_*.sql") if p.name != base.name
    )

    with engine.connect() as conn:
        _apply_sql_file(conn, base)
        conn.commit()
        for migration in migrations:
            _apply_sql_file(conn, migration)
            conn.commit()
            print(f"[OK] Migration applied: {migration.name}")
    print("[OK] Schema applied successfully.")


def check_connection() -> bool:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


if __name__ == "__main__":
    run_schema()
