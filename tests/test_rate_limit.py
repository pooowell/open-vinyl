"""Rate limiter rules, without a database: keys are faked, usage isn't flushed."""

import pytest

from openvinyl import keys
from openvinyl.keys import Caller, RateLimiter


@pytest.fixture
def limiter(monkeypatch):
    lim = RateLimiter(require_keys=True)
    plans = {"ov_live_small": Caller("key", "k1", 1, "test", per_minute=5, per_day=8),
             "ov_live_other": Caller("key", "k2", 2, "test", per_minute=5, per_day=8)}
    monkeypatch.setattr(lim, "_lookup", lambda key: plans.get(key))
    monkeypatch.setattr(lim, "_today_count", lambda caller, day: lim._day_counts.setdefault((caller.id, day), 0))
    monkeypatch.setattr(lim, "_ensure_flusher", lambda: None)
    return lim


def test_key_required(limiter):
    d = limiter.check(None, "1.2.3.4")
    assert (d.allowed, d.status) == (False, 401)


def test_wrong_format_and_unknown_key(limiter):
    assert limiter.check("sk-something", "ip").status == 401
    assert limiter.check("ov_live_unknown", "ip").status == 401


def test_burst_then_429_with_retry_after(limiter):
    results = [limiter.check("ov_live_small", "ip") for _ in range(6)]
    assert [r.allowed for r in results] == [True] * 5 + [False]
    assert results[-1].status == 429 and int(results[-1].headers["Retry-After"]) >= 1
    assert results[0].headers["X-RateLimit-Remaining"] == "4"


def test_bucket_refills(limiter, monkeypatch):
    t = [1000.0]
    monkeypatch.setattr(keys.time, "monotonic", lambda: t[0])
    for _ in range(5):
        assert limiter.check("ov_live_small", "ip").allowed
    assert not limiter.check("ov_live_small", "ip").allowed
    t[0] += 12  # 5 per minute = one token every 12 s
    assert limiter.check("ov_live_small", "ip").allowed


def test_daily_quota(limiter, monkeypatch):
    t = [0.0]
    monkeypatch.setattr(keys.time, "monotonic", lambda: t[0])
    allowed = 0
    for _ in range(20):
        t[0] += 60  # wait out the burst limit every time
        allowed += limiter.check("ov_live_small", "ip").allowed
    assert allowed == 8
    d = limiter.check("ov_live_small", "ip")
    assert d.status == 429 and "Daily limit" in d.error


def test_keys_are_limited_separately(limiter):
    for _ in range(5):
        limiter.check("ov_live_small", "ip")
    assert not limiter.check("ov_live_small", "ip").allowed
    assert limiter.check("ov_live_other", "ip").allowed


def test_usage_recorded_including_refusals(limiter):
    for _ in range(7):
        limiter.check("ov_live_small", "ip")
    assert sum(v[0] for v in limiter._pending.values()) == 5
    assert sum(v[1] for v in limiter._pending.values()) == 2


def test_anonymous_when_keys_optional():
    lim = RateLimiter(require_keys=False)
    lim._ensure_flusher = lambda: None
    d = lim.check(None, "9.9.9.9")
    assert d.allowed and d.caller.kind == "anonymous"


def test_new_key_format():
    k = keys.new_key()
    assert k.startswith("ov_live_") and len(k) == 40 and k[8:].isalnum()
    assert keys.hash_key(k) != k and len(keys.hash_key(k)) == 64


def test_no_daily_cap(monkeypatch):
    lim = RateLimiter(require_keys=True)
    caller = Caller("key", "k9", 9, "free", per_minute=5, per_day=None)
    monkeypatch.setattr(lim, "_lookup", lambda key: caller)
    monkeypatch.setattr(lim, "_today_count", lambda c, day: lim._day_counts.setdefault((c.id, day), 0))
    monkeypatch.setattr(lim, "_ensure_flusher", lambda: None)
    t = [0.0]
    monkeypatch.setattr(keys.time, "monotonic", lambda: t[0])
    for _ in range(50):
        t[0] += 60
        d = lim.check("ov_live_any", "ip")
        assert d.allowed and "X-RateLimit-Daily-Limit" not in d.headers


def test_client_ip_ignores_spoofed_forwarded_for():
    from starlette.requests import Request

    from openvinyl.api import client_ip

    def req(xff=None, real=None):
        headers = []
        if xff:
            headers.append((b"x-forwarded-for", xff.encode()))
        if real:
            headers.append((b"x-real-ip", real.encode()))
        return Request({"type": "http", "headers": headers, "client": ("10.0.0.9", 1234)})

    assert client_ip(req(xff="6.6.6.6", real="203.0.113.7")) == "203.0.113.7"   # edge-set header wins
    assert client_ip(req(xff="6.6.6.6, 203.0.113.7")) == "203.0.113.7"
    assert client_ip(req()) == "10.0.0.9"


def test_anonymous_has_a_daily_ceiling():
    lim = RateLimiter(require_keys=False)
    lim._ensure_flusher = lambda: None
    d = lim.check(None, "198.51.100.1")
    assert d.allowed and d.headers["X-RateLimit-Daily-Limit"] == "5000"
