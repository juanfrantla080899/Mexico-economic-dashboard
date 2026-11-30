# Mexico Economic Monitor

A self-updating dashboard of 8 indicators for the Mexican economy, built to answer one question:

> **Is Mexico's economy slowing, and is Banxico's rate cutting consistent with inflation, the peso and external conditions?**

| # | Indicator | Source (series code) | Frequency | Transformation |
|---|-----------|----------------------|-----------|----------------|
| 1 | Real GDP growth | INEGI, PIB trimestral (736183) | Quarterly | None (annual % change of original figures, as published) |
| 2 | Monthly activity (IGAE) | INEGI (737121) | Monthly | Annual % change computed from the index |
| 3 | Headline and core inflation | INEGI, INPC (910406, 910407) | Monthly | None; shown against Banxico's 3% ± 1 target |
| 4 | Banxico target rate and real rate | Banxico SIE (SF61745) + INEGI | Daily / monthly | Real rate = month-end target minus headline inflation |
| 5 | FIX exchange rate (MXN per USD) and real effective exchange rate | Banxico SIE (SF43718); BIS (WS_EER M.R.B.MX) | Daily / monthly | None |
| 6 | Exports, imports, trade balance | INEGI, Balanza comercial (33860, 33861, 33229) | Monthly | Rolling 12 month sums; USD millions to billions |
| 7 | Urban unemployment rate (32 cities) | INEGI, ENOE (444612) | Monthly | None |
| 8 | Remittance inflows | Banxico SIE (SE27803) | Monthly | Rolling 12 month sum; annual % change of that sum |

**Exchange rate conventions.** FIX is quoted as pesos per US dollar, so a higher value is a weaker peso. The BIS real effective exchange rate (2020 = 100) is the other way round: a higher value is a stronger peso in real terms.

## How it works

```
GitHub Actions (on a schedule) ──► pipeline/fetch.py ──► commits docs/data.json + docs/refresh_log.json
                                                         │
                       GitHub Pages (serves /docs) ◄─────┘  docs/index.html reads data.json
```

* **Schedule** (`.github/workflows/refresh.yml`): 06:20, 12:40 and 13:20 Mexico City time on weekdays (right after INEGI's 06:00 releases, the FIX publication and Banxico's 13:00 announcements) plus every 4 hours as a catch-all. New releases show up within hours.
* **Two timestamps.** "Last successful refresh" (when the page last downloaded every series) is shown at the top, separate from each chart's "Latest observation" (the period the newest data point refers to).
* **Resilient.** If one source is down, its previous data stay on the page with a warning, and the other series still update.
* **Log.** Every run is appended to `docs/refresh_log.json` and shown on the page, including runs where no source had published anything new.

## Setup (about 15 minutes)

1. **Get two free API tokens** (each is an instant web form, sent to your email):
   * Banxico SIE: https://www.banxico.org.mx/SieAPIRest/service/v1/token
   * INEGI Indicadores: https://www.inegi.org.mx/app/desarrolladores/generatoken/Usuarios/token_Verify
2. **Create a public GitHub repository** (for example `mexico-economic-monitor`) and upload every file in this folder, keeping the folder structure. The `.github` folder is hidden on Mac (press `Cmd + Shift + .` in Finder to see it). It must be included.
3. **Add the tokens as secrets:** repository *Settings → Secrets and variables → Actions → New repository secret*. Create `BANXICO_TOKEN` and `INEGI_TOKEN`.
4. **Turn on Pages:** *Settings → Pages → Build and deployment → Source: Deploy from a branch → `main`, folder `/docs`*.
5. **Run the first refresh:** *Actions → "Refresh data and publish dashboard" → Run workflow*. When it finishes (about 1 minute) the dashboard is live at `https://<your-user>.github.io/<repo-name>/`.

## Proving a refresh worked (for the assignment)

* Open the run in the **Actions** tab and expand the step *"Download data from Banxico, INEGI and BIS"*. The log lists every series with its latest observation and whether it brought new data. Screenshot it.
* The **Refresh log** table at the bottom of the dashboard shows the same information for the last 12 runs.

## Verifying observations against the source

Add one entry per series to `docs/verification.json` after checking the value on the source's website. The dashboard compares it automatically and shows ✓ Match or ✗ Differs:

```json
[
  {"series": "infl_headline", "date": "2026-10-01", "source_value": 3.45,
   "checked_on": "2026-11-20", "source_url": "https://www.inegi.org.mx/temas/inpc/"}
]
```

Series keys are listed in `pipeline/series.py`. Dates use the first day of the period (monthly `YYYY-MM-01`; quarterly uses the first month of the quarter, e.g. Q3 = `YYYY-07-01`; daily is the exact date).

## Running locally

```bash
export BANXICO_TOKEN=...  INEGI_TOKEN=...
python pipeline/fetch.py            # writes docs/data.json
python -m http.server -d docs 8000  # open http://localhost:8000
python tests/test_pipeline.py       # offline test with synthetic data
```

No packages to install: the pipeline uses only Python's standard library, and Chart.js 4.4.4 loads from the jsDelivr CDN.
