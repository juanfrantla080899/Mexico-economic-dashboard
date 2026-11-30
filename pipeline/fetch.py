"""Download every series, apply the documented transformations and write
docs/data.json plus an append-only refresh log (docs/refresh_log.json).

Run:  python pipeline/fetch.py
Env:  BANXICO_TOKEN, INEGI_TOKEN  (free tokens; stored as GitHub secrets)

Design rules
* Each series is fetched independently. If one source fails, the previous
  copy of that series is kept and flagged "stale"; the rest still update.
* A refresh counts as successful only if every series was fetched.
* Tokens never appear in logs or output files.
"""
from __future__ import annotations

import csv
import io
import json
import os
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parent))
from series import SERIES, START  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "docs" / "data.json"
LOG_FILE = ROOT / "docs" / "refresh_log.json"
LOG_KEEP = 300

UA = {"User-Agent": "mexico-macro-dashboard/1.0 (student project)"}


# --------------------------------------------------------------------- HTTP
def http_get(url: str, headers: dict | None = None, retries: int = 3) -> str:
    last = None
    for attempt in range(retries):
        try:
            req = Request(url, headers={**UA, **(headers or {})})
            with urlopen(req, timeout=60) as r:  # noqa: S310 (fixed https hosts)
                return r.read().decode("utf-8-sig")
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"{type(last).__name__}: {str(last)[:160]}")


def scrub(msg: str) -> str:
    for t in (os.environ.get("BANXICO_TOKEN"), os.environ.get("INEGI_TOKEN")):
        if t:
            msg = msg.replace(t, "***")
    return msg


def num(x) -> float | None:
    if x is None:
        return None
    s = str(x).strip().replace(",", "")
    if s in ("", "N/E", "NaN", "n.d.", "NA"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


# ------------------------------------------------------------------ parsers
def parse_banxico(text: str) -> tuple[list, dict]:
    """SIE API v1 JSON -> ([(iso_date, value)], meta)."""
    js = json.loads(text)
    s = js["bmx"]["series"][0]
    obs = []
    for d in s.get("datos", []):
        v = num(d.get("dato"))
        if v is None:
            continue
        dd, mm, yy = d["fecha"].split("/")
        obs.append((f"{yy}-{mm}-{dd}", v))
    return obs, {"source_title": s.get("titulo")}


def inegi_period_to_iso(p: str, freq: str) -> str:
    y, sub = p.split("/")[:2]
    k = int(sub)
    if freq == "Q":
        return f"{y}-{3 * (k - 1) + 1:02d}-01"  # first month of the quarter
    return f"{y}-{k:02d}-01"


def parse_inegi(text: str, freq: str) -> tuple[list, dict]:
    js = json.loads(text)
    s = js["Series"][0]
    obs = []
    for o in s.get("OBSERVATIONS", []):
        v = num(o.get("OBS_VALUE"))
        if v is None:
            continue
        obs.append((inegi_period_to_iso(o["TIME_PERIOD"], freq), v))
    meta = {"source_last_update": s.get("LASTUPDATE"), "source_unit_code": s.get("UNIT")}
    return obs, meta


def parse_bis(text: str) -> tuple[list, dict]:
    rows = csv.DictReader(io.StringIO(text))
    obs = []
    for r in rows:
        tp = r.get("TIME_PERIOD") or r.get("Time period") or r.get("TIME_PERIOD:Time period")
        val = r.get("OBS_VALUE") or r.get("Value") or r.get("OBS_VALUE:Observation Value")
        v = num(val)
        if not tp or v is None:
            continue
        obs.append((tp[:7] + "-01", v))
    if not obs:
        raise ValueError("BIS response had no TIME_PERIOD/OBS_VALUE rows")
    return obs, {}


# ----------------------------------------------------------------- fetchers
def fetch_banxico(code: str) -> tuple[list, dict]:
    tok = os.environ.get("BANXICO_TOKEN", "").strip()
    if not tok:
        raise RuntimeError("BANXICO_TOKEN is not set")
    end = date.today().isoformat()
    url = f"https://www.banxico.org.mx/SieAPIRest/service/v1/series/{code}/datos/{START}/{end}"
    return parse_banxico(http_get(url, {"Bmx-Token": tok, "Accept": "application/json"}))


def fetch_inegi(code: str, freq: str) -> tuple[list, dict]:
    tok = os.environ.get("INEGI_TOKEN", "").strip()
    if not tok:
        raise RuntimeError("INEGI_TOKEN is not set")
    url = ("https://www.inegi.org.mx/app/api/indicadores/desarrolladores/jsonxml/INDICATOR/"
           f"{code}/es/00/false/BIE-BISE/2.0/{quote(tok, safe='')}?type=json")
    return parse_inegi(http_get(url, {"Accept": "application/json"}), freq)


def fetch_bis(code: str) -> tuple[list, dict]:
    flow, key = code.split("/")
    url = (f"https://stats.bis.org/api/v1/data/{flow}/{key}/all"
           f"?startPeriod={START[:7]}&detail=dataonly&format=csv")
    return parse_bis(http_get(url, {"Accept": "text/csv"}))


def fetch_one(cfg: dict) -> tuple[list, dict]:
    p = cfg["provider"]
    if p == "banxico":
        return fetch_banxico(cfg["code"])
    if p == "inegi":
        return fetch_inegi(cfg["code"], cfg["freq"])
    if p == "bis":
        return fetch_bis(cfg["code"])
    raise ValueError(p)


# ---------------------------------------------------------- transformations
def as_map(obs):
    return {d: v for d, v in obs}


def shift_month(iso: str, months: int) -> str:
    y, m = int(iso[:4]), int(iso[5:7])
    t = y * 12 + (m - 1) + months
    return f"{t // 12:04d}-{t % 12 + 1:02d}-01"


def pct_change_yoy(obs, months=12):
    m = as_map(obs)
    out = []
    for d, v in obs:
        prev = m.get(shift_month(d, -months))
        if prev:
            out.append((d, round((v / prev - 1) * 100, 2)))
    return out


def rolling_sum(obs, n=12, scale=1.0):
    m = as_map(obs)
    out = []
    for d, _ in obs:
        window = [m.get(shift_month(d, -k)) for k in range(n)]
        if all(w is not None for w in window):
            out.append((d, round(sum(window) * scale, 3)))
    return out


def month_end_values(daily):
    """Last available daily value in each month -> monthly series."""
    out = {}
    for d, v in daily:
        out[d[:7] + "-01"] = v
    return sorted(out.items())


def step_points(daily):
    """Keep only the days on which a step series changes, plus the last day."""
    out = []
    for i, (d, v) in enumerate(daily):
        if i == 0 or v != daily[i - 1][1] or i == len(daily) - 1:
            out.append((d, v))
    return out


def build_derived(raw: dict) -> dict:
    g = lambda k: raw.get(k, {}).get("obs", [])  # noqa: E731
    der = {}

    def add(key, name, units, how, obs, freq="M"):
        der[key] = {"name": name, "units": units, "transformation": how,
                    "freq": freq, "obs": obs,
                    "latest_date": obs[-1][0] if obs else None}

    add("igae_yoy", "IGAE, annual % change", "% change vs same month of previous year",
        "Computed from the IGAE index (original series): value / value 12 months earlier, minus 1, times 100.",
        pct_change_yoy(g("igae")))
    rate_m = month_end_values(g("policy_rate"))
    infl = as_map(g("infl_headline"))
    add("real_rate", "Ex post real policy rate", "Percentage points",
        "Banxico target rate on the last day of each month minus headline annual inflation for that month.",
        [(d, round(v - infl[d], 2)) for d, v in rate_m if d in infl])
    add("policy_rate_steps", "Banxico target rate", "% per year",
        "Daily series reduced to the dates on which the rate changed (plus the latest day). No values altered.",
        step_points(g("policy_rate")), freq="D")
    add("exports_12m", "Exports, rolling 12 month total", "Billions of US dollars",
        "Sum of the latest 12 monthly values, divided by 1,000.",
        rolling_sum(g("exports"), 12, 0.001))
    add("imports_12m", "Imports, rolling 12 month total", "Billions of US dollars",
        "Sum of the latest 12 monthly values, divided by 1,000.",
        rolling_sum(g("imports"), 12, 0.001))
    add("trade_balance_bn", "Monthly trade balance", "Billions of US dollars",
        "Monthly value divided by 1,000. Positive = surplus.",
        [(d, round(v / 1000, 3)) for d, v in g("trade_balance")])
    add("trade_balance_12m", "Trade balance, rolling 12 month total", "Billions of US dollars",
        "Sum of the latest 12 monthly balances, divided by 1,000.",
        rolling_sum(g("trade_balance"), 12, 0.001))
    rem12 = rolling_sum(g("remittances"), 12, 0.001)
    add("remittances_12m", "Remittances, rolling 12 month total", "Billions of US dollars",
        "Sum of the latest 12 monthly inflows, divided by 1,000.", rem12)
    add("remittances_yoy", "Remittances, annual % change (12 month totals)",
        "% change", "Rolling 12 month total vs the same total 12 months earlier.",
        pct_change_yoy(rem12))
    return der


# --------------------------------------------------------------------- main
def load_json(p: Path, default):
    try:
        return json.loads(p.read_text())
    except Exception:  # noqa: BLE001
        return default


def run(fetcher=fetch_one, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    stamp = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    old = load_json(DATA_FILE, {})
    old_series = old.get("series", {})
    out_series, run_rows, ok_all = {}, [], True

    for key, cfg in SERIES.items():
        entry = {k: v for k, v in cfg.items()}
        prev = old_series.get(key, {})
        try:
            obs, meta = fetcher(cfg)
            obs = sorted((d, v) for d, v in obs if d >= START)
            if not obs:
                raise ValueError("no observations returned")
            changed = obs != [tuple(x) for x in prev.get("obs", [])]
            entry.update(meta)
            entry.update(status="ok", error=None, fetched_utc=stamp, obs=obs,
                         latest_date=obs[-1][0], latest_value=obs[-1][1],
                         last_changed_utc=stamp if changed else prev.get("last_changed_utc", stamp))
            run_rows.append({"series": key, "status": "ok", "n_obs": len(obs),
                             "latest_date": obs[-1][0], "latest_value": obs[-1][1],
                             "new_data": changed})
        except Exception as e:  # noqa: BLE001
            ok_all = False
            err = scrub(str(e))
            if prev.get("obs"):
                entry.update({k: prev.get(k) for k in
                              ("obs", "latest_date", "latest_value", "fetched_utc",
                               "last_changed_utc", "source_title", "source_last_update")})
            else:
                entry.update(obs=[], latest_date=None, latest_value=None)
            entry.update(status="stale" if prev.get("obs") else "missing", error=err)
            run_rows.append({"series": key, "status": "error", "error": err})
            print(f"[warn] {key}: {err}", file=sys.stderr)
        out_series[key] = entry

    data = {
        "title": "Mexico Economic Monitor",
        "sample_start": START,
        "last_attempt_utc": stamp,
        "last_successful_refresh_utc": stamp if ok_all else old.get("last_successful_refresh_utc"),
        "series": out_series,
        "derived": build_derived(out_series),
    }
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    DATA_FILE.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))

    log = load_json(LOG_FILE, [])
    n_ok = sum(r["status"] == "ok" for r in run_rows)
    log.insert(0, {"run_utc": stamp,
                   "result": "success" if ok_all else ("partial" if n_ok else "failed"),
                   "series_ok": n_ok, "series_total": len(run_rows),
                   "series_with_new_data": sum(bool(r.get("new_data")) for r in run_rows),
                   "trigger": os.environ.get("GITHUB_EVENT_NAME", "manual"),
                   "details": run_rows})
    LOG_FILE.write_text(json.dumps(log[:LOG_KEEP], ensure_ascii=False, indent=1))

    for r in run_rows:
        if r["status"] == "ok":
            flag = "NEW" if r["new_data"] else "unchanged"
            print(f"{r['series']:<16} ok   latest {r['latest_date']} = {r['latest_value']:<12} "
                  f"({r['n_obs']} obs, {flag})")
        else:
            print(f"{r['series']:<16} FAIL {r['error']}")
    print(f"Refresh {stamp}: {n_ok}/{len(run_rows)} series ok")
    return data


if __name__ == "__main__":
    d = run()
    # Fail the workflow only if nothing at all could be fetched.
    sys.exit(0 if any(s["status"] == "ok" for s in d["series"].values()) else 1)
