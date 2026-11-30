"""Offline test: feed synthetic responses in each provider's real wire format
through the real parsers and transformations. Writes to a temp folder, never to
docs/. Run:  python tests/test_pipeline.py [outdir]
"""
import json
import math
import random
import sys
import tempfile
from datetime import date, timedelta, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import fetch  # noqa: E402
from series import SERIES  # noqa: E402

random.seed(7)
END = date(2026, 11, 17)


def months(n_back=142):
    y, m = 2015, 1
    out = []
    while (y, m) <= (2026, 10):
        out.append((y, m))
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def banxico_payload(code):
    pts = []
    if code in ("SF43718", "SF61745"):
        d = date(2015, 1, 2)
        v = 14.7 if code == "SF43718" else 3.0
        while d <= END:
            if d.weekday() < 5:
                if code == "SF43718":
                    v = max(15.5, min(25.5, v * math.exp(random.gauss(0.00005, 0.006))))
                    shown = f"{v:.4f}"
                else:
                    t = (d.year - 2015) + d.month / 12
                    target = 3 + 8.25 * math.exp(-((t - 8.6) / 2.6) ** 2) + (4 if 2017 < t < 2020 else 0)
                    v = round(target * 4) / 4
                    shown = f"{v:.2f}"
                pts.append({"fecha": d.strftime("%d/%m/%Y"), "dato": shown})
            d += timedelta(days=1)
    else:
        for y, m in months():
            v = 2200 + (y - 2015) * 380 + 400 * math.sin(m / 2) + random.gauss(0, 120)
            pts.append({"fecha": f"01/{m:02d}/{y}", "dato": f"{v:,.2f}"})
        pts.append({"fecha": "01/11/2026", "dato": "N/E"})
    return json.dumps({"bmx": {"series": [{"idSerie": code, "titulo": f"Synthetic {code}", "datos": pts}]}})


def inegi_payload(code, freq):
    obs = []
    if freq == "Q":
        for y in range(2015, 2027):
            for q in range(1, 5):
                if (y, q) > (2026, 3):
                    continue
                v = -8.6 if (y, q) == (2020, 2) else 2.0 + random.gauss(0, 1.2)
                obs.append({"TIME_PERIOD": f"{y}/{q:02d}", "OBS_VALUE": f"{v:.6f}"})
    else:
        last = (2026, 9) if code in ("737121",) else (2026, 10)
        for i, (y, m) in enumerate(months()):
            if (y, m) > last:
                continue
            if code == "737121":
                v = 100 + i * 0.12 + 3 * math.sin(m) - (18 if (y, m) in ((2020, 4), (2020, 5)) else 0)
            elif code in ("910406", "910407"):
                v = 3.5 + 3.5 * math.exp(-((i - 92) / 14) ** 2) + random.gauss(0, 0.2) - (0.4 if code == "910407" else 0)
            elif code == "444612":
                v = 3.4 + random.gauss(0, 0.25) + (1.5 if (y, m) in ((2020, 5), (2020, 6)) else 0)
            elif code == "33860":
                v = 32000 + i * 160 + random.gauss(0, 1500)
            elif code == "33861":
                v = 32500 + i * 158 + random.gauss(0, 1500)
            else:
                v = random.gauss(-300, 1200)
            obs.append({"TIME_PERIOD": f"{y}/{m:02d}", "OBS_VALUE": f"{v:.6f}"})
    obs.reverse()  # INEGI returns newest first
    return json.dumps({"Header": {}, "Series": [{"INDICADOR": code, "FREQ": "6", "UNIT": "1",
                                                 "LASTUPDATE": "11/11/2026 12:00:00",
                                                 "OBSERVATIONS": obs}]})


def bis_payload():
    lines = ["FREQ,EER_TYPE,EER_BASKET,REF_AREA,TIME_PERIOD,OBS_VALUE"]
    v = 100.0
    for y, m in months():
        v *= math.exp(random.gauss(0.001, 0.02))
        lines.append(f"M,R,B,MX,{y}-{m:02d},{v:.2f}")
    return "\n".join(lines)


def fake_fetch(cfg):
    p, c = cfg["provider"], cfg["code"]
    if p == "banxico":
        return fetch.parse_banxico(banxico_payload(c))
    if p == "inegi":
        return fetch.parse_inegi(inegi_payload(c, cfg["freq"]), cfg["freq"])
    return fetch.parse_bis(bis_payload())


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp())
    out.mkdir(parents=True, exist_ok=True)
    fetch.DATA_FILE = out / "data.json"
    fetch.LOG_FILE = out / "refresh_log.json"

    # Run 1: all good.  Run 2: same data, one source down -> stale + partial.
    d1 = fetch.run(fake_fetch, now=datetime(2026, 11, 18, 18, 15, tzinfo=timezone.utc))
    assert all(s["status"] == "ok" for s in d1["series"].values())
    assert d1["series"]["igae"]["obs"][0][0] == "2015-01-01"
    assert d1["series"]["gdp_yoy"]["latest_date"] == "2026-07-01"   # Q3 2026
    assert d1["series"]["remittances"]["latest_date"] == "2026-10-01"  # N/E skipped
    assert d1["derived"]["real_rate"]["obs"], "real rate empty"
    assert len(d1["derived"]["policy_rate_steps"]["obs"]) < 200

    def flaky(cfg):
        if cfg["provider"] == "bis":
            raise RuntimeError("HTTPError: 503 Service Unavailable")
        return fake_fetch(cfg)

    random.seed(7)
    d2 = fetch.run(flaky, now=datetime(2026, 11, 18, 21, 15, tzinfo=timezone.utc))
    assert d2["series"]["reer"]["status"] == "stale" and d2["series"]["reer"]["obs"]
    assert d2["last_successful_refresh_utc"] == "2026-11-18T18:15:00Z"
    log = json.loads(fetch.LOG_FILE.read_text())
    assert log[0]["result"] == "partial" and log[1]["result"] == "success"
    assert log[0]["series_with_new_data"] == 0, log[0]

    # Run 3: recover; restore all-good state for the demo page.
    random.seed(7)
    d3 = fetch.run(fake_fetch, now=datetime(2026, 11, 19, 0, 15, tzinfo=timezone.utc))
    assert d3["last_successful_refresh_utc"] == "2026-11-19T00:15:00Z"
    print("ALL TESTS PASSED ->", out)


if __name__ == "__main__":
    main()
