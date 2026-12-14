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
                where table_schema in ('discogs', 'musicbrainz', 'cover_art_archive', 'cover', 'wikidata', 'catalog', 'derived', 'contrib', 'account', 'ops') and table_type = 'BASE TABLE'
                order by 1"""
        ).fetchall()
        for (name,) in rows:
            count = conn.execute(f"select count(*) from {name}").fetchone()[0]
            print(f"  {name:<34} {count:>12,} rows")
    return 0


def cmd_ingest(args: argparse.Namespace) -> int:
    from openvinyl import discogs

    return discogs.main_ingest(args.entity, args.dump, args.file, args.limit)


def cmd_ingest_mb(args: argparse.Namespace) -> int:
    from openvinyl import musicbrainz

    return musicbrainz.main_ingest(args.part, args.export)


def cmd_embed_covers(args: argparse.Namespace) -> int:
    from openvinyl import covers

    covers.backfill(args.limit, args.workers, log=lambda m: print(m, flush=True))
    return 0


def cmd_ingest_wikidata(_args: argparse.Namespace) -> int:
    from openvinyl import wikidata

    wikidata.load(log=lambda m: print(m, flush=True))
    return 0


def cmd_serve(args: argparse.Namespace) -> int:
    import uvicorn

    uvicorn.run("openvinyl.api:app", host=args.host, port=args.port, reload=args.reload)
    return 0


def cmd_openapi(args: argparse.Namespace) -> int:
    """Write the API's OpenAPI spec (used by the Mintlify docs in site/)."""
    import json
    from pathlib import Path

    from openvinyl.api import app

    spec = app.openapi()
    spec["servers"] = [{"url": args.server, "description": "Open Vinyl API"},
                       {"url": "http://127.0.0.1:8000", "description": "self-hosted (openvinyl serve)"}]
    Path(args.out).write_text(json.dumps(spec, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote {args.out}: {len(spec['paths'])} paths")
    return 0


def cmd_keys(args: argparse.Namespace) -> int:
    """Admin view of developers and keys (the website is the normal way to manage keys)."""
    from openvinyl import keys

    with db.connect() as conn:
        if args.action == "create":
            key = keys.create_key(args.email, args.name or "cli")
            print(f"{key}\n(shown once; only its hash is stored)")
        elif args.action == "revoke":
            n = conn.execute("update account.api_key set revoked_at = now() where prefix = %s and revoked_at is null",
                             (args.prefix,)).rowcount
            conn.commit()
            print(f"revoked {n} key(s)")
        elif args.action == "plan":
            n = conn.execute("update account.developer set plan = %s where email = lower(%s)", (args.plan, args.email)).rowcount
            conn.commit()
            print(f"updated {n} developer(s)")
        else:
            rows = conn.execute(
                """select d.email, d.plan, k.prefix, k.name, k.revoked_at is not null,
                          coalesce((select sum(requests) from account.api_usage u where u.key_id = k.id
                                     and u.day > current_date - 30), 0), k.last_used_at
                     from account.api_key k join account.developer d on d.id = k.developer_id
                    order by d.email, k.created_at""").fetchall()
            for email, plan, prefix, name, revoked, used, last in rows:
                state = "revoked" if revoked else "active"
                print(f"{email:<32} {plan:<8} {prefix}…  {name:<20} {state:<8} {used:>8,} req/30d  last {last or '-'}")
    return 0


def cmd_publish(args: argparse.Namespace) -> int:
    import os

    from openvinyl import publish

    url = os.environ.get("TARGET_DATABASE_URL")
    if not url:
        print("Set TARGET_DATABASE_URL to the hosted database (e.g. Neon's DATABASE_URL_UNPOOLED); it isn't taken as "
              "an argument so the password stays out of shell history.")
        return 2
    publish.publish(url, args.only, log=lambda m: print(m, flush=True), resume=args.resume)
    return 0


def cmd_build_catalog(args: argparse.Namespace) -> int:
    from openvinyl import catalog

    catalog.build(log=lambda m: print(m, flush=True))
    if not args.skip_derive:
        from openvinyl import derive

        derive.build(log=lambda m: print(m, flush=True))
    return 0


def cmd_derive(args: argparse.Namespace) -> int:
    from openvinyl import derive

    if args.report:
        derive.report()
    else:
        derive.build(log=lambda m: print(m, flush=True))
    return 0


def cmd_check_upstream(args: argparse.Namespace) -> int:
    import json

    from openvinyl import pipeline

    status = pipeline.check_upstream(wikidata_max_age_days=args.wikidata_max_age_days)
    if args.github_output:
        pipeline.write_github_outputs(status, args.github_output)
    if args.json:
        print(json.dumps(status, indent=2))
    else:
        for k, v in status.items():
            print(f"{k}: {v}")
    return 0


def cmd_fetch(args: argparse.Namespace) -> int:
    from openvinyl import pipeline

    log = lambda m: print(m, flush=True)  # noqa: E731
    if args.source == "discogs":
        dump, files = pipeline.fetch_discogs(args.dump, log=log)
        log(f"fetch: discogs {dump} ready ({len(files)} files)")
    else:
        export, files = pipeline.fetch_musicbrainz(args.export, log=log)
        log(f"fetch: musicbrainz {export} ready ({len(files)} files)")
    return 0


def cmd_quality_gate(args: argparse.Namespace) -> int:
    from openvinyl import pipeline

    pipeline.run_quality_gates(
        min_albums=args.min_albums,
        min_pressings=args.min_pressings,
        min_covers=args.min_covers,
        min_isrcs=args.min_isrcs,
        min_holdout_precision=args.min_precision,
        log=lambda m: print(m, flush=True),
    )
    return 0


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
    mb = sub.add_parser("ingest-mb", help="load a MusicBrainz full export (replaces the loaded tables)")
    mb.add_argument("part", choices=["core", "tracks", "cover-art", "all"])
    mb.add_argument("--export", required=True, help="export folder name, e.g. 20261114-002230")
    mb.set_defaults(func=cmd_ingest_mb)
    sub.add_parser("ingest-wikidata", help="pull Wikidata items with a Discogs ID (replaces wikidata.*)").set_defaults(func=cmd_ingest_wikidata)
    bc = sub.add_parser("build-catalog", help="rebuild catalog.album and catalog.pressing, then derived fields")
    bc.add_argument("--skip-derive", action="store_true")
    bc.set_defaults(func=cmd_build_catalog)
    dv = sub.add_parser("derive", help="rebuild derived fields and record each rule's metrics")
    dv.add_argument("--report", action="store_true", help="only show the latest run's metrics")
    dv.set_defaults(func=cmd_derive)
    srv = sub.add_parser("serve", help="run the HTTP API (docs at /docs)")
    srv.add_argument("--host", default="127.0.0.1")
    srv.add_argument("--port", type=int, default=8000)
    srv.add_argument("--reload", action="store_true")
    srv.set_defaults(func=cmd_serve)
    ks = sub.add_parser("keys", help="list, create or revoke API keys; set a developer's plan")
    ks.add_argument("action", choices=["list", "create", "revoke", "plan"])
    ks.add_argument("--email")
    ks.add_argument("--name")
    ks.add_argument("--prefix", help="key prefix shown by 'keys list', e.g. ov_live_AbCd")
    ks.add_argument("--plan", choices=["free", "partner"])
    ks.set_defaults(func=cmd_keys)
    pb = sub.add_parser("publish", help="copy the tables the API serves to the hosted database (TARGET_DATABASE_URL)")
    pb.add_argument("--only", nargs="+", help="publish just these tables, e.g. catalog.album derived.pressing_value")
    pb.add_argument("--resume", action="store_true", help="keep loaded data; skip key ranges already on the target")
    pb.set_defaults(func=cmd_publish)
    oa = sub.add_parser("openapi", help="write the OpenAPI spec for the docs site")
    oa.add_argument("--out", default="site/api-reference/openapi.json")
    oa.add_argument("--server", default="https://api.openvinyl.dev")
    oa.set_defaults(func=cmd_openapi)
    emb = sub.add_parser("embed-covers", help="embed Cover Art Archive front covers (resumable)")
    emb.add_argument("--limit", type=int, default=1000, help="covers to embed in this run")
    emb.add_argument("--workers", type=int, default=4, help="parallel image downloads")
    emb.set_defaults(func=cmd_embed_covers)
    cu = sub.add_parser("check-upstream", help="check whether newer Discogs, MusicBrainz or Wikidata dumps exist")
    cu.add_argument("--json", action="store_true", help="print result as JSON")
    cu.add_argument("--github-output", help="append key=value lines to a GITHUB_OUTPUT file")
    cu.add_argument("--wikidata-max-age-days", type=int, default=25)
    cu.set_defaults(func=cmd_check_upstream)
    ft = sub.add_parser("fetch", help="download and SHA256-verify upstream dumps")
    ft.add_argument("source", choices=["discogs", "musicbrainz"])
    ft.add_argument("--dump", help="Discogs dump date (YYYY-MM-01; default: latest)")
    ft.add_argument("--export", help="MusicBrainz export folder (YYYYMMDD-HHMMSS; default: LATEST)")
    ft.set_defaults(func=cmd_fetch)
    qg = sub.add_parser("quality-gate", help="run pre-publish data quality assertions against local Postgres")
    qg.add_argument("--min-albums", type=int, default=3_800_000)
    qg.add_argument("--min-pressings", type=int, default=8_000_000)
    qg.add_argument("--min-covers", type=int, default=600_000)
    qg.add_argument("--min-isrcs", type=int, default=100_000)
    qg.add_argument("--min-precision", type=float, default=0.94)
    qg.set_defaults(func=cmd_quality_gate)
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
