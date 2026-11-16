"""Command line entry point: `openvinyl <command>`."""

import argparse
import sys

from openvinyl import db


def cmd_migrate(_args: argparse.Namespace) -> int:
    with db.connect() as conn:
        applied = db.migrate(conn)
    if applied:
        print("Applied:", ", ".join(applied))
    else:
        print("Database is up to date.")
    return 0


def cmd_status(_args: argparse.Namespace) -> int:
    with db.connect() as conn:
        pending = [p.stem for p in db.pending_migrations(conn)]
        print(f"Database: {db.database_url()}")
        print("Pending migrations:", ", ".join(pending) if pending else "none")
        rows = conn.execute(
            """select table_schema || '.' || table_name
                 from information_schema.tables
                where table_schema in ('discogs', 'ops')
                order by 1"""
        ).fetchall()
        for (name,) in rows:
            count = conn.execute(f"select count(*) from {name}").fetchone()[0]
            print(f"  {name:<34} {count:>12,} rows")
    return 0


def cmd_ingest(args: argparse.Namespace) -> int:
    from openvinyl import discogs

    return discogs.main_ingest(args.entity, args.dump, args.file, args.limit)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="openvinyl")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("migrate", help="apply pending database migrations").set_defaults(func=cmd_migrate)
    sub.add_parser("status", help="show migrations and table row counts").set_defaults(func=cmd_status)
    ing = sub.add_parser("ingest", help="load a Discogs dump file (replaces that entity's current data)")
    ing.add_argument("entity", choices=["releases", "masters", "artists", "labels", "all"])
    ing.add_argument("--dump", required=True, help="dump date, e.g. 2026-11-01")
    ing.add_argument("--file", help="path to the .xml.gz (default: data/discogs_<date>_<entity>.xml.gz)")
    ing.add_argument("--limit", type=int, help="stop after this many kept records (for testing)")
    ing.set_defaults(func=cmd_ingest)
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
