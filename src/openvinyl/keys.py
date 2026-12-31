"""API keys and rate limits for the hosted API.

Every /v1 request goes through `RateLimiter.check()`:

1. **Who is calling.** `Authorization: Bearer ov_live_…` (or `X-API-Key`). The key is hashed and
   looked up in account.api_key, with a short in-process cache so most requests skip the database.
   Without a key, the request counts as anonymous (by client IP) unless keys are required
   (`OPENVINYL_REQUIRE_KEYS=1`, which the hosted API sets; self-hosting leaves it off).
2. **Burst limit.** A token bucket per key: `per_minute` tokens, refilled evenly over a minute.
3. **Daily quota.** `per_day` requests per UTC day.
4. **Usage.** Counted in memory and added to account.api_usage every few seconds, so the dashboard
   sees it without a database write per request.

Limits are kept in this process's memory. That is right for one API process; running several
behind a load balancer needs a shared store (Redis) for the buckets, see docs/design.md.
"""

from __future__ import annotations

import hashlib
import json
import os
import threading
import time
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from openvinyl import db

KEY_PREFIX = "ov_live_"
CACHE_SECONDS = 15            # a revoked key stops working within this many seconds
FLUSH_SECONDS = 5             # how often usage is written to the database
BUCKET_TTL_SECONDS = 3600     # evict idle IP/key buckets after 1 hour so memory stays bounded
MAX_KEY_CACHE = 10_000        # cap cached valid key lookups
MAX_INVALID_KEY_CACHE = 2_000 # cap cached invalid key hashes to prevent OOM from random keys
MAX_BUCKETS = 50_000          # hard cap on in-memory rate-limit buckets
ANON = {"per_minute": 30, "per_day": 5000}   # no key: limited per IP; the daily ceiling slows bulk copying


def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


@dataclass
class Caller:
    kind: str                     # "key" or "anonymous"
    id: str                       # key id, or client IP
    key_id: int | None
    plan: str
    per_minute: int
    per_day: int | None            # None: no daily cap


@dataclass
class Decision:
    allowed: bool
    status: int = 200             # 401 or 429 when refused
    error: str | None = None
    headers: dict[str, str] = field(default_factory=dict)
    caller: Caller | None = None
    reason: str | None = None     # structured reason: invalid_key, revoked_key, key_required, rate_limit_minute, rate_limit_day
    upstash_fallback: bool = False


@dataclass
class _Bucket:
    tokens: float
    updated: float


class _UpstashLimiter:
    """Shared fixed-window rate limit counters over Upstash Redis REST API (for serverless deployments)."""

    def __init__(self, url: str, token: str, timeout: float = 1.5) -> None:
        self.url = url.rstrip("/")
        self.token = token
        self.timeout = timeout
        self._client = None
        try:
            import httpx  # bundled via mcp/fastapi stack; reuses persistent TLS keep-alive pool
            self._client = httpx.Client(
                base_url=self.url,
                headers={"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"},
                timeout=self.timeout,
                limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
            )
        except Exception:
            self._client = None

    def increment(self, caller_id: str, minute_bucket: int, day: str, *, include_daily: bool = True) -> tuple[int, int]:
        min_key = f"ov:rl:m:{caller_id}:{minute_bucket}"
        commands: list[list[Any]] = [
            ["INCR", min_key],
            ["EXPIRE", min_key, 120, "NX"],
        ]
        if include_daily:
            day_key = f"ov:rl:d:{caller_id}:{day}"
            commands.extend([
                ["INCR", day_key],
                ["EXPIRE", day_key, 172800, "NX"],
            ])
        payload = json.dumps(commands).encode("utf-8")
        if self._client is not None:
            resp = self._client.post("/pipeline", content=payload)
            resp.raise_for_status()
            data = resp.json()
        else:
            req = urllib.request.Request(
                f"{self.url}/pipeline",
                data=payload,
                headers={
                    "Authorization": f"Bearer {self.token}",
                    "Content-Type": "application/json",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        min_count = int(data[0]["result"])
        day_count = int(data[2]["result"]) if include_daily and len(data) > 2 else 0
        return min_count, day_count


class RateLimiter:
    def __init__(self, require_keys: bool | None = None, upstash: _UpstashLimiter | None = None) -> None:
        self.require_keys = (os.environ.get("OPENVINYL_REQUIRE_KEYS", "").lower() in ("1", "true", "yes")
                             if require_keys is None else require_keys)
        self._lock = threading.Lock()
        self._keys: dict[str, tuple[float, Caller | None]] = {}    # key hash -> (fetched_at, caller)
        self._buckets: dict[str, _Bucket] = {}
        self._day_counts: dict[tuple[str, str], int] = {}          # (caller id, day) -> requests today
        self._pending: dict[tuple[int, str], list[int]] = {}       # (key_id, day) -> [requests, limited]
        self._flusher: threading.Thread | None = None
        self._last_prune: float = 0.0
        self._upstash = upstash

    def _get_upstash(self) -> _UpstashLimiter | None:
        if self._upstash is not None:
            return self._upstash
        url = (os.environ.get("UPSTASH_REDIS_REST_URL") or os.environ.get("KV_REST_API_URL") or "").strip()
        token = (os.environ.get("UPSTASH_REDIS_REST_TOKEN") or os.environ.get("KV_REST_API_TOKEN") or "").strip()
        if url and token:
            self._upstash = _UpstashLimiter(url, token)
            return self._upstash
        return None

    # ------------------------------------------------------------------ lookup

    def _prune_keys_locked(self, now: float) -> None:
        expired = [h for h, (ts, _) in self._keys.items() if now - ts >= CACHE_SECONDS]
        for h in expired:
            del self._keys[h]
        # Bound negative (invalid key) entries separately so random key floods can't evict real keys or OOM.
        negatives = [h for h, (_, caller) in self._keys.items() if caller is None]
        if len(negatives) > MAX_INVALID_KEY_CACHE:
            negatives.sort(key=lambda h: self._keys[h][0])
            for h in negatives[: len(negatives) - MAX_INVALID_KEY_CACHE]:
                del self._keys[h]
        if len(self._keys) > MAX_KEY_CACHE:
            oldest = sorted(self._keys, key=lambda h: self._keys[h][0])
            for h in oldest[: len(self._keys) - MAX_KEY_CACHE]:
                del self._keys[h]

    def _prune_buckets_locked(self, now: float) -> None:
        if now - self._last_prune < 60 and len(self._buckets) <= MAX_BUCKETS:
            return
        self._last_prune = now
        stale = [k for k, b in self._buckets.items() if now - b.updated >= BUCKET_TTL_SECONDS]
        for k in stale:
            del self._buckets[k]
        if len(self._buckets) > MAX_BUCKETS:
            oldest = sorted(self._buckets, key=lambda k: self._buckets[k].updated)
            for k in oldest[: len(self._buckets) - MAX_BUCKETS]:
                del self._buckets[k]

    def _lookup(self, key: str) -> Caller | None:
        h = hash_key(key)
        now = time.monotonic()
        with self._lock:
            cached = self._keys.get(h)
            if cached and now - cached[0] < CACHE_SECONDS:
                return cached[1]
        with db.connection() as conn:
            row = conn.execute(
                """select k.id, p.name, p.per_minute, p.per_day
                     from account.api_key k
                     join account.developer d on d.id = k.developer_id
                     join account.plan p on p.name = d.plan
                    where k.key_hash = %s and k.revoked_at is null and d.disabled_at is null""",
                (h,)).fetchone()
        caller = Caller("key", f"k{row[0]}", row[0], row[1], row[2], row[3]) if row else None
        with self._lock:
            self._keys[h] = (now, caller)
            if len(self._keys) > MAX_INVALID_KEY_CACHE:
                self._prune_keys_locked(now)
        return caller

    def _today_count(self, caller: Caller, day: str) -> int:
        """Requests already made today. Queries the database on the first call for a key today."""
        if caller.key_id is not None:
            with db.connection() as conn:
                row = conn.execute("select requests from account.api_usage where key_id = %s and day = %s",
                                   (caller.key_id, day)).fetchone()
            return row[0] if row else 0
        return 0

    # ------------------------------------------------------------------ check

    def check(self, key: str | None, client_ip: str, *, record_usage: bool = True) -> Decision:
        if key:
            if not key.startswith(KEY_PREFIX):
                return Decision(False, 401, "That isn't an Open Vinyl API key. Keys start with ov_live_.",
                                reason="invalid_key")
            caller = self._lookup(key)
            if caller is None:
                return Decision(False, 401, "This API key is invalid or has been revoked.",
                                reason="revoked_key")
        elif self.require_keys:
            return Decision(False, 401, "An API key is required. Send it as 'Authorization: Bearer <key>'. "
                                        "Get one at https://openvinyl.dev",
                            reason="key_required")
        else:
            caller = Caller("anonymous", f"ip:{client_ip}", None, "anonymous", ANON["per_minute"], ANON["per_day"])

        now_wall = datetime.now(timezone.utc)
        day = now_wall.date().isoformat()
        reset_day = int((datetime.combine(now_wall.date() + timedelta(days=1), datetime.min.time(),
                                          tzinfo=timezone.utc)).timestamp())

        upstash_fallback = False
        if (upstash := self._get_upstash()) is not None:
            decision = self._check_upstash(upstash, caller, day, now_wall, reset_day, record_usage=record_usage)
            if decision is not None:
                return decision
            upstash_fallback = True

        day_key = (caller.id, day)
        # Seed today's usage count from Postgres *outside* self._lock so DB I/O never stalls other requests.
        with self._lock:
            has_day_count = day_key in self._day_counts
        seeded_count = 0 if has_day_count else self._today_count(caller, day)

        now = time.monotonic()
        with self._lock:
            used_today = self._day_counts.setdefault(day_key, seeded_count)
            if caller.per_day is not None and used_today >= caller.per_day:
                if record_usage:
                    self._record(caller, day, limited=True)
                    self._ensure_flusher_locked()
                return Decision(False, 429, f"Daily limit of {caller.per_day:,} requests reached. It resets at 00:00 UTC.",
                                self._headers(caller.per_day, 0, reset_day, retry=reset_day - int(now_wall.timestamp())),
                                caller, reason="rate_limit_day", upstash_fallback=upstash_fallback)

            b = self._buckets.get(caller.id)
            rate = caller.per_minute / 60.0
            if b is None:
                b = self._buckets[caller.id] = _Bucket(float(caller.per_minute), now)
                self._prune_buckets_locked(now)
            b.tokens = min(caller.per_minute, b.tokens + (now - b.updated) * rate)
            b.updated = now
            if b.tokens < 1:
                wait = max(1, int((1 - b.tokens) / rate + 0.999))
                if record_usage:
                    self._record(caller, day, limited=True)
                    self._ensure_flusher_locked()
                return Decision(False, 429, f"Too many requests: the limit is {caller.per_minute} per minute. "
                                            f"Retry in {wait}s.",
                                self._headers(caller.per_minute, 0, int(time.time()) + wait, retry=wait), caller,
                                reason="rate_limit_minute", upstash_fallback=upstash_fallback)
            b.tokens -= 1
            self._day_counts[day_key] = used_today + 1
            if record_usage:
                self._record(caller, day, limited=False)
                self._ensure_flusher_locked()
            refill = int(time.time() + (caller.per_minute - b.tokens) / rate)
            headers = self._headers(caller.per_minute, int(b.tokens), refill)
            if caller.per_day is not None:
                headers["X-RateLimit-Daily-Limit"] = str(caller.per_day)
                headers["X-RateLimit-Daily-Remaining"] = str(caller.per_day - used_today - 1)
        return Decision(True, headers=headers, caller=caller, upstash_fallback=upstash_fallback)

    def _check_upstash(self, upstash: _UpstashLimiter, caller: Caller, day: str,
                       now_wall: datetime, reset_day: int, *, record_usage: bool = True) -> Decision | None:
        ts = int(now_wall.timestamp())
        minute_bucket = ts // 60
        minute_reset = (minute_bucket + 1) * 60
        try:
            if caller.per_day is None:
                try:
                    min_count, day_count = upstash.increment(caller.id, minute_bucket, day, include_daily=False)
                except TypeError:
                    # Backwards compatibility for custom test stubs with 3-arg increment()
                    min_count, day_count = upstash.increment(caller.id, minute_bucket, day)
            else:
                min_count, day_count = upstash.increment(caller.id, minute_bucket, day)
        except Exception as e:
            print(f"upstash rate-limit fallback: {e!r}", flush=True)
            return None

        if caller.per_day is not None and day_count > caller.per_day:
            if record_usage:
                with self._lock:
                    self._record(caller, day, limited=True)
                    self._ensure_flusher_locked()
            return Decision(
                False, 429,
                f"Daily limit of {caller.per_day:,} requests reached. It resets at 00:00 UTC.",
                self._headers(caller.per_day, 0, reset_day, retry=reset_day - ts),
                caller,
                reason="rate_limit_day",
            )
        if min_count > caller.per_minute:
            wait = max(1, minute_reset - ts)
            if record_usage:
                with self._lock:
                    self._record(caller, day, limited=True)
                    self._ensure_flusher_locked()
            return Decision(
                False, 429,
                f"Too many requests: the limit is {caller.per_minute} per minute. Retry in {wait}s.",
                self._headers(caller.per_minute, 0, minute_reset, retry=wait),
                caller,
                reason="rate_limit_minute",
            )
        if record_usage:
            with self._lock:
                self._record(caller, day, limited=False)
                self._ensure_flusher_locked()
        headers = self._headers(caller.per_minute, max(0, caller.per_minute - min_count), minute_reset)
        if caller.per_day is not None:
            headers["X-RateLimit-Daily-Limit"] = str(caller.per_day)
            headers["X-RateLimit-Daily-Remaining"] = str(max(0, caller.per_day - day_count))
        return Decision(True, headers=headers, caller=caller)

    @staticmethod
    def _headers(limit: int, remaining: int, reset: int, retry: int | None = None) -> dict[str, str]:
        h = {"X-RateLimit-Limit": str(limit), "X-RateLimit-Remaining": str(max(0, remaining)),
             "X-RateLimit-Reset": str(reset)}
        if retry is not None:
            h["Retry-After"] = str(max(1, retry))
        return h

    # ------------------------------------------------------------------ usage

    def _record(self, caller: Caller, day: str, limited: bool) -> None:
        if caller.key_id is None:
            return
        counts = self._pending.setdefault((caller.key_id, day), [0, 0])
        counts[1 if limited else 0] += 1

    def _ensure_flusher(self) -> None:
        if self._flusher is None or not self._flusher.is_alive():
            self._flusher = threading.Thread(target=self._flush_loop, name="usage-flush", daemon=True)
            self._flusher.start()

    def _ensure_flusher_locked(self) -> None:
        self._ensure_flusher()

    def _flush_loop(self) -> None:
        while True:
            time.sleep(FLUSH_SECONDS)
            try:
                self.flush()
            except Exception as e:  # keep counting; the next flush retries
                print(f"usage flush failed: {e!r}", flush=True)

    def flush(self) -> int:
        """Write pending usage to account.api_usage. Returns the number of rows touched."""
        with self._lock:
            pending, self._pending = self._pending, {}
            # Drop counters for past days so memory doesn't grow.
            today = datetime.now(timezone.utc).date().isoformat()
            self._day_counts = {k: v for k, v in self._day_counts.items() if k[1] == today}
        if not pending:
            return 0
        try:
            with db.connection() as conn:
                for (key_id, day), (req, lim) in pending.items():
                    conn.execute(
                        """insert into account.api_usage (key_id, day, requests, limited) values (%s, %s, %s, %s)
                           on conflict (key_id, day) do update
                              set requests = account.api_usage.requests + excluded.requests,
                                  limited = account.api_usage.limited + excluded.limited""",
                        (key_id, day, req, lim))
                    conn.execute("update account.api_key set last_used_at = now() where id = %s", (key_id,))
                conn.commit()
        except Exception:
            with self._lock:  # put the counts back so they aren't lost
                for k, (req, lim) in pending.items():
                    c = self._pending.setdefault(k, [0, 0])
                    c[0] += req
                    c[1] += lim
            raise
        return len(pending)


# ---------------------------------------------------------------------- admin (CLI)

def new_key() -> str:
    """ov_live_ + 32 random base62 characters (~190 bits)."""
    import secrets
    import string

    alphabet = string.ascii_letters + string.digits
    return KEY_PREFIX + "".join(secrets.choice(alphabet) for _ in range(32))


def create_key(email: str, name: str) -> str:
    """Create a key for a developer (created if new). Returns the full key, which isn't stored."""
    import psycopg

    with db.connect() as conn:
        dev_id = conn.execute(
            """insert into account.developer (email) values (lower(%s))
               on conflict (email) do update set email = excluded.email returning id""", (email,)).fetchone()[0]
        for _ in range(5):
            key = new_key()
            try:
                conn.execute("insert into account.api_key (developer_id, name, prefix, key_hash) values (%s, %s, %s, %s)",
                             (dev_id, name, key[:16], hash_key(key)))
                conn.commit()
                return key
            except psycopg.errors.UniqueViolation:
                conn.rollback()
        raise RuntimeError("failed to generate a unique API key prefix after 5 attempts")
