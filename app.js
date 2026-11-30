/* Mexico Economic Monitor: renders docs/data.json into tiles and charts. */
(() => {
  "use strict";
  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const TZ = "America/Mexico_City";
  const css = (v) => getComputedStyle(document.querySelector(".viz-root")).getPropertyValue(v).trim();
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---------- formatting
  const ts = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) || 1);
  function period(iso, freq) {
    if (!iso) return "n/a";
    const y = iso.slice(0, 4), m = +iso.slice(5, 7);
    if (freq === "Q") return `Q${Math.floor((m - 1) / 3) + 1} ${y}`;
    if (freq === "M") return `${MONTHS[m - 1]} ${y}`;
    return `${+iso.slice(8, 10)} ${MONTHS[m - 1]} ${y}`;
  }
  const FREQ = { D: "Daily (business days)", M: "Monthly", Q: "Quarterly" };
  const fmt = (v, d = 1) => v == null || isNaN(v) ? "n/a" : v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const signed = (v, d = 1) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(Math.abs(v), d);
  function when(isoUtc) {
    if (!isoUtc) return "never";
    const d = new Date(isoUtc);
    return new Intl.DateTimeFormat("en-US", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" }).format(d) + " (Mexico City)";
  }

  // ---------- data access
  let DATA, RANGE = "2015";
  const raw = (k) => DATA.series[k] || { obs: [] };
  const der = (k) => DATA.derived[k] || { obs: [] };
  const last = (obs, n = 1) => obs.length >= n ? obs[obs.length - n] : null;
  function valueAt(obs, iso) { const r = obs.find((o) => o[0] === iso); return r ? r[1] : null; }
  function monthsBack(iso, k) { const y = +iso.slice(0, 4), m = +iso.slice(5, 7) - 1 - k; const t = y * 12 + m; return `${String(Math.floor(t / 12)).padStart(4, "0")}-${String((t % 12) + 1).padStart(2, "0")}-01`; }
  function nearestOnOrBefore(obs, iso) { let r = null; for (const o of obs) { if (o[0] <= iso) r = o; else break; } return r; }

  function minTs() {
    if (RANGE === "2015") return ts(DATA.sample_start);
    const n = new Date(); n.setUTCFullYear(n.getUTCFullYear() - +RANGE); return n.getTime();
  }

  // ---------- chart plumbing (one axis per chart, thin marks, recessive grid)
  const charts = [];
  const bandPlugin = {
    id: "band",
    beforeDatasetsDraw(c, _a, o) {
      if (!o || !o.from) return;
      const { ctx, chartArea: a, scales: { y } } = c;
      const top = y.getPixelForValue(o.to), bot = y.getPixelForValue(o.from);
      ctx.save(); ctx.fillStyle = css("--band"); ctx.fillRect(a.left, Math.max(top, a.top), a.width, Math.min(bot, a.bottom) - Math.max(top, a.top));
      const t = y.getPixelForValue(o.target);
      ctx.strokeStyle = css("--text-muted"); ctx.lineWidth = 1; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(a.left, t); ctx.lineTo(a.right, t); ctx.stroke();
      ctx.fillStyle = css("--text-secondary"); ctx.font = "500 11px Inter, system-ui"; ctx.textAlign = "left";
      ctx.fillText(o.label, a.left + 6, a.top + 11);
      ctx.restore();
    },
  };
  const zeroPlugin = {
    id: "zero",
    beforeDatasetsDraw(c, _a, o) {
      if (!o || !o.on) return;
      const { ctx, chartArea: a, scales: { y } } = c; const p = y.getPixelForValue(0);
      if (p < a.top || p > a.bottom) return;
      ctx.save(); ctx.strokeStyle = css("--text-muted"); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.left, p); ctx.lineTo(a.right, p); ctx.stroke(); ctx.restore();
    },
  };
  Chart.register(bandPlugin, zeroPlugin);

  function yearTicks(scale) {
    const span = (scale.max - scale.min) / 31557600000, ticks = [];
    const start = new Date(scale.min), end = new Date(scale.max);
    if (span > 3.5) {
      const step = span > 8 ? 2 : 1;
      for (let y = start.getUTCFullYear() + 1; y <= end.getUTCFullYear(); y++) if (y % step === 0) ticks.push({ value: Date.UTC(y, 0, 1) });
    } else {
      for (let y = start.getUTCFullYear(); y <= end.getUTCFullYear(); y++)
        for (const m of [0, 6]) { const t = Date.UTC(y, m, 1); if (t >= scale.min && t <= scale.max) ticks.push({ value: t }); }
    }
    scale.ticks = ticks;
  }

  function makeChart(el, spec) {
    const lo = minTs();
    const ds = spec.series.map((s) => {
      const pts = s.obs.filter((o) => ts(o[0]) >= lo).map((o) => ({ x: ts(o[0]), y: o[1], iso: o[0] }));
      const color = css(s.color || "--series-1");
      return spec.bar ? {
        type: "bar", label: s.label, data: pts, backgroundColor: s.colorFn ? pts.map((p) => css(s.colorFn(p.y))) : color,
        borderRadius: 4, borderSkipped: "start", maxBarThickness: 24, barPercentage: 0.9, categoryPercentage: 1, _freq: s.freq, _unit: s.unit, _d: s.d,
      } : {
        type: "line", label: s.label, data: pts, borderColor: color, backgroundColor: color, borderWidth: 2,
        pointRadius: 0, pointHoverRadius: 5, pointHoverBorderWidth: 2, pointHoverBorderColor: css("--surface-1"),
        stepped: s.stepped ? "before" : false, tension: 0, borderJoinStyle: "round", borderCapStyle: "round", _freq: s.freq, _unit: s.unit, _d: s.d,
      };
    });
    if (!ds.some((d) => d.data.length)) { el.innerHTML = `<div class="empty">No data yet. It will appear after the first successful refresh.</div>`; return; }
    const canvas = document.createElement("canvas"); el.innerHTML = ""; el.appendChild(canvas);
    const grid = css("--grid"), muted = css("--text-muted");
    let xmin = Infinity, xmax = -Infinity;
    ds.forEach((d) => d.data.forEach((p) => { xmin = Math.min(xmin, p.x); xmax = Math.max(xmax, p.x); }));
    const pad = spec.bar ? (spec.series[0].freq === "Q" ? 50 : 18) * 86400000 : 0;
    const c = new Chart(canvas, {
      data: { datasets: ds },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, parsing: true, normalized: true,
        interaction: { mode: spec.bar ? "nearest" : "index", axis: "x", intersect: false },
        layout: { padding: { top: 4, right: 6 } },
        scales: {
          x: { type: "linear", min: xmin - pad, max: xmax + pad, afterBuildTicks: yearTicks, grid: { display: false }, border: { color: grid },
            ticks: { color: muted, font: { size: 11 }, maxRotation: 0, autoSkip: false, callback: (v) => { const d = new Date(v); return d.getUTCMonth() === 0 ? d.getUTCFullYear() : MONTHS[d.getUTCMonth()] + " " + String(d.getUTCFullYear()).slice(2); } } },
          y: { grid: { color: grid, drawTicks: false }, border: { display: false }, suggestedMin: spec.yMin, suggestedMax: spec.yMax, beginAtZero: !!spec.zero,
            ticks: { color: muted, font: { size: 11 }, padding: 6, maxTicksLimit: 6, callback: (v) => spec.yfmt ? spec.yfmt(v) : v } },
        },
        plugins: {
          legend: { display: false },
          band: spec.band || {}, zero: { on: !!spec.zeroLine },
          tooltip: {
            backgroundColor: css("--surface-1"), titleColor: css("--text-primary"), bodyColor: css("--text-secondary"),
            borderColor: css("--border"), borderWidth: 1, padding: 10, boxPadding: 4, usePointStyle: true,
            titleFont: { weight: "600" },
            callbacks: {
              title: (items) => items.length ? period(items[0].raw.iso, items[0].dataset._freq) : "",
              label: (it) => ` ${it.dataset.label}: ${fmt(it.raw.y, it.dataset._d ?? 2)}${it.dataset._unit || ""}`,
            },
          },
        },
      },
    });
    charts.push(c);
  }

  // ---------- plain language takeaways and tile logic
  function gdpText() {
    const o = raw("gdp_yoy").obs; const l = last(o); if (!l) return "";
    const s = l[1] > 0.05 ? `grew ${fmt(l[1])}%` : l[1] < -0.05 ? `shrank ${fmt(-l[1])}%` : "was flat";
    return `In ${period(l[0], "Q")} the economy ${s} compared with the same quarter a year earlier.`;
  }
  function igaeText() {
    const o = der("igae_yoy").obs; const l = last(o); if (!l) return "";
    const avg = o.slice(-3).reduce((a, b) => a + b[1], 0) / Math.min(3, o.length);
    return `Monthly activity in ${period(l[0], "M")} was ${l[1] >= 0 ? fmt(l[1]) + "% above" : fmt(-l[1]) + "% below"} a year earlier; the last three months average ${signed(avg)}%.`;
  }
  function inflText() {
    const l = last(raw("infl_headline").obs), c = last(raw("infl_core").obs); if (!l) return "";
    const pos = l[1] > 4 ? "above Banxico's tolerance range (2% to 4%)" : l[1] < 2 ? "below the tolerance range" : "inside Banxico's 2% to 4% tolerance range";
    return `Prices rose ${fmt(l[1], 2)}% over the year to ${period(l[0], "M")}, ${pos}. Core inflation, which excludes volatile items, was ${c ? fmt(c[1], 2) + "%" : "n/a"}.`;
  }
  function lastRateChange() {
    const o = der("policy_rate_steps").obs; if (o.length < 2) return null;
    for (let i = o.length - 1; i > 0; i--) if (o[i][1] !== o[i - 1][1]) return { date: o[i][0], from: o[i - 1][1], to: o[i][1] };
    return null;
  }
  function rateText() {
    const l = last(raw("policy_rate").obs), rr = last(der("real_rate").obs), ch = lastRateChange(); if (!l) return "";
    let s = `Banxico's target rate is ${fmt(l[1], 2)}%.`;
    if (ch) s += ` Its last move was a ${ch.to < ch.from ? "cut" : "hike"} of ${fmt(Math.abs(ch.to - ch.from) * 100, 0)} basis points on ${period(ch.date, "D")}.`;
    if (rr) s += ` After inflation the real rate is ${signed(rr[1])} points, so policy is ${rr[1] > 1 ? "still restrictive" : rr[1] > 0 ? "mildly restrictive" : "loose"}.`;
    return s;
  }
  function fxText() {
    const o = raw("usdmxn").obs, l = last(o); if (!l) return "";
    const m = nearestOnOrBefore(o, monthsBack(l[0], 1).slice(0, 8) + l[0].slice(8));
    const y = nearestOnOrBefore(o, monthsBack(l[0], 12).slice(0, 8) + l[0].slice(8));
    const chg = (a) => a ? (l[1] / a[1] - 1) * 100 : null;
    const cm = chg(m), cy = chg(y);
    const word = (c) => c == null ? "" : c > 0 ? `weaker (${signed(c)}% pesos per dollar)` : `stronger (${signed(c)}% pesos per dollar)`;
    return `One dollar buys ${fmt(l[1], 2)} pesos. Versus a year ago the peso is ${word(cy)}${cm != null ? `; versus a month ago it is ${cm > 0 ? "weaker" : "stronger"}` : ""}.`;
  }
  function tradeText() {
    const l = last(der("trade_balance_12m").obs); if (!l) return "";
    return `Over the 12 months to ${period(l[0], "M")} Mexico ${l[1] >= 0 ? "sold" : "bought"} US$${fmt(Math.abs(l[1]))} billion more goods ${l[1] >= 0 ? "to" : "from"} the world than it ${l[1] >= 0 ? "bought" : "sold"}.`;
  }
  function unempText() {
    const o = raw("unemployment").obs, l = last(o); if (!l) return "";
    const y = valueAt(o, monthsBack(l[0], 12));
    return `${fmt(l[1], 1)}% of the labour force in Mexico's 32 largest cities was looking for work in ${period(l[0], "M")}${y != null ? ` (${fmt(y, 1)}% a year earlier)` : ""}. The urban rate runs above the national one, and informal work keeps both low even in downturns.`;
  }
  function remitText() {
    const l = last(der("remittances_12m").obs), g = last(der("remittances_yoy").obs); if (!l) return "";
    return `Mexicans abroad sent home US$${fmt(l[1])} billion in the 12 months to ${period(l[0], "M")}${g ? `, ${g[1] >= 0 ? "up" : "down"} ${fmt(Math.abs(g[1]))}% from a year earlier` : ""}.`;
  }

  function tile(t) {
    return `<a class="tile" href="#${t.anchor}">
      <span class="label">${esc(t.label)}</span>
      <span class="value">${t.value}${t.unit ? `<small>${esc(t.unit)}</small>` : ""}</span>
      <span class="delta">${t.delta || ""}</span>
      <span class="asof">Latest observation: ${esc(t.asof)}</span>
    </a>`;
  }
  function arrow(d, goodWhenUp, dp) {
    if (d == null || isNaN(d)) return "";
    const dir = d > 0 ? "up" : d < 0 ? "down" : "";
    const tone = goodWhenUp == null || !dir ? "" : ((d > 0) === goodWhenUp ? "good" : "bad");
    return `<b class="${dir} ${tone}">${d > 0 ? "▲" : d < 0 ? "▼" : "●"} ${signed(d, dp ?? (Math.abs(d) < 0.1 && d !== 0 ? 2 : 1))}</b>`;
  }

  function renderTiles() {
    const T = [];
    const g = raw("gdp_yoy").obs, gl = last(g), gp = last(g, 2);
    T.push({ anchor: "c-gdp", label: "Real GDP growth, annual", value: gl ? fmt(gl[1]) : "n/a", unit: "%", asof: period(gl?.[0], "Q"), delta: gl && gp ? `${arrow(gl[1] - gp[1], true)} pp vs previous quarter` : "" });
    const i = der("igae_yoy").obs, il = last(i), ip = last(i, 2);
    T.push({ anchor: "c-igae", label: "Monthly activity (IGAE), annual", value: il ? fmt(il[1]) : "n/a", unit: "%", asof: period(il?.[0], "M"), delta: il && ip ? `${arrow(il[1] - ip[1], true)} pp vs previous month` : "" });
    const h = raw("infl_headline").obs, hl = last(h), hp = last(h, 2);
    T.push({ anchor: "c-infl", label: "Headline inflation, annual", value: hl ? fmt(hl[1], 2) : "n/a", unit: "%", asof: period(hl?.[0], "M"), delta: hl && hp ? `${arrow(hl[1] - hp[1], hl[1] < 3)} pp vs previous month` : "" });
    const r = raw("policy_rate").obs, rl = last(r), ch = lastRateChange();
    T.push({ anchor: "c-rate", label: "Banxico target rate", value: rl ? fmt(rl[1], 2) : "n/a", unit: "%", asof: period(rl?.[0], "D"), delta: ch ? `${arrow(ch.to - ch.from, null, 2)} pp at last move, ${period(ch.date, "D")}` : "" });
    const f = raw("usdmxn").obs, fl = last(f), fm = fl ? nearestOnOrBefore(f, monthsBack(fl[0], 1).slice(0, 8) + fl[0].slice(8)) : null;
    T.push({ anchor: "c-fx", label: "Exchange rate (MXN per USD)", value: fl ? fmt(fl[1], 2) : "n/a", unit: "", asof: period(fl?.[0], "D"), delta: fl && fm ? `${arrow((fl[1] / fm[1] - 1) * 100, null)}% vs a month ago (up = weaker peso)` : "" });
    const t = der("trade_balance_12m").obs, tl = last(t), tp = last(t, 2);
    T.push({ anchor: "c-trade", label: "Trade balance, last 12 months", value: tl ? (tl[1] < 0 ? "−" : "") + "$" + fmt(Math.abs(tl[1])) : "n/a", unit: " bn", asof: period(tl?.[0], "M"), delta: tl && tp ? `${arrow(tl[1] - tp[1], true)} bn vs previous month` : "" });
    const u = raw("unemployment").obs, ul = last(u), uy = ul ? valueAt(u, monthsBack(ul[0], 12)) : null;
    T.push({ anchor: "c-unemp", label: "Urban unemployment (32 cities)", value: ul ? fmt(ul[1]) : "n/a", unit: "%", asof: period(ul?.[0], "M"), delta: ul && uy != null ? `${arrow(ul[1] - uy, false)} pp vs a year ago` : "" });
    const m = der("remittances_12m").obs, ml = last(m), mg = last(der("remittances_yoy").obs);
    T.push({ anchor: "c-remit", label: "Remittances, last 12 months", value: ml ? "$" + fmt(ml[1]) : "n/a", unit: " bn", asof: period(ml?.[0], "M"), delta: mg ? `${arrow(mg[1], true)}% vs a year earlier` : "" });
    $("#tiles").innerHTML = T.map(tile).join("");
  }

  // ---------- cards
  function metaBlock(rows, keys) {
    const st = keys.map((k) => raw(k)).filter((s) => s.status && s.status !== "ok");
    const status = st.length
      ? `<span class="chip warn">⚠ Showing previous data: ${esc(st.map((s) => s.name).join(", "))} could not be refreshed (${esc(st[0].error || "error")})</span>`
      : `<span class="chip">✓ Up to date with source</span>`;
    return `<dl class="meta">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}<dt>Status</dt><dd>${status}</dd></dl>`;
  }
  const src = (k) => { const s = raw(k); return `<a href="${esc(s.check_url)}" target="_blank" rel="noopener">${esc(s.source)}</a>${s.code ? ` <span style="color:var(--text-muted)">[series ${esc(s.code)}]</span>` : ""}`; };
  const lo = (k, f) => period(raw(k).latest_date, f || raw(k).freq);
  const pct = (v) => v + "%";
  const key = (items) => `<div class="legend">${items.map(([c, l, box]) => `<span><i class="${box ? "box" : ""}" style="background:${css(c)}"></i>${esc(l)}</span>`).join("")}</div>`;

  const CARDS = [
    { id: "c-gdp", n: 1, title: "Real GDP growth", text: gdpText,
      body: () => [`<div class="chart" data-c="gdp"></div>`],
      charts: () => ({ gdp: { bar: true, zeroLine: true, yfmt: pct, series: [{ label: "Real GDP, annual change", obs: raw("gdp_yoy").obs, freq: "Q", unit: "%", d: 1, colorFn: (v) => v < 0 ? "--series-2" : "--series-1" }] } }),
      meta: () => [["Units", "% change vs same quarter a year earlier, constant 2018 prices, original (not seasonally adjusted) figures"], ["Frequency", "Quarterly"], ["Source", src("gdp_yoy")], ["Latest observation", lo("gdp_yoy")], ["Transformation", "None. Annual rate as published by INEGI. Orange bars mark contractions."]], keys: ["gdp_yoy"] },
    { id: "c-igae", n: 2, title: "Monthly economic activity (IGAE)", text: igaeText,
      body: () => [`<div class="chart" data-c="igae"></div>`],
      charts: () => ({ igae: { zeroLine: true, yfmt: pct, series: [{ label: "IGAE, annual change", obs: der("igae_yoy").obs, freq: "M", unit: "%", d: 1 }] } }),
      meta: () => [["Units", "% change vs same month a year earlier"], ["Frequency", "Monthly (published about 7 weeks after the month ends)"], ["Source", src("igae")], ["Latest observation", lo("igae")], ["Transformation", esc(der("igae_yoy").transformation)]], keys: ["igae"] },
    { id: "c-infl", n: 3, title: "Inflation", text: inflText,
      body: () => [key([["--series-1", "Headline"], ["--series-2", "Core"]]), `<div class="chart" data-c="infl"></div>`],
      charts: () => ({ infl: { yfmt: pct, yMin: 0, band: { from: 2, to: 4, target: 3, label: "Shaded: Banxico target 3%, tolerance 2% to 4%" }, series: [
        { label: "Headline", obs: raw("infl_headline").obs, freq: "M", unit: "%", d: 2 },
        { label: "Core", obs: raw("infl_core").obs, freq: "M", unit: "%", d: 2, color: "--series-2" }] } }),
      meta: () => [["Units", "% change of the consumer price index (INPC) vs same month a year earlier"], ["Frequency", "Monthly"], ["Source", src("infl_headline") + "; core: series " + esc(raw("infl_core").code)], ["Latest observation", lo("infl_headline")], ["Transformation", "None. Annual rates as published by INEGI. Shaded band is Banxico's tolerance range."]], keys: ["infl_headline", "infl_core"] },
    { id: "c-rate", n: 4, title: "Monetary policy: Banxico target rate", text: rateText,
      body: () => [key([["--series-1", "Target rate (nominal)"], ["--series-2", "Real rate (target minus inflation)"]]), `<div class="chart" data-c="rate"></div>`],
      charts: () => ({ rate: { zeroLine: true, yfmt: pct, series: [
        { label: "Target rate", obs: der("policy_rate_steps").obs, freq: "D", unit: "%", d: 2, stepped: true },
        { label: "Real rate", obs: der("real_rate").obs, freq: "M", unit: " pp", d: 2, color: "--series-2" }] } }),
      meta: () => [["Units", "% per year (target rate); percentage points (real rate)"], ["Frequency", "Daily target rate; real rate monthly"], ["Source", src("policy_rate") + "; inflation from INEGI"], ["Latest observation", `Target rate ${lo("policy_rate")}; real rate ${period(der("real_rate").latest_date, "M")}`], ["Transformation", esc(der("real_rate").transformation)]], keys: ["policy_rate", "infl_headline"] },
    { id: "c-fx", n: 5, title: "The peso: nominal and real exchange rate", text: fxText,
      body: () => [`<div class="sub">FIX rate, pesos per US dollar (up = weaker peso)</div>`, `<div class="chart" data-c="fx"></div>`, `<div class="sub">Real effective exchange rate, index 2020 = 100 (up = stronger peso)</div>`, `<div class="chart short" data-c="reer"></div>`],
      charts: () => ({ fx: { yfmt: (v) => v.toFixed(0), series: [{ label: "MXN per USD", obs: raw("usdmxn").obs, freq: "D", unit: "", d: 4 }] },
                reer: { yfmt: (v) => v.toFixed(0), series: [{ label: "REER index", obs: raw("reer").obs, freq: "M", unit: "", d: 1 }] } }),
      meta: () => [["Units", "FIX: Mexican pesos per one US dollar (MXN/USD). REER: index, 2020 = 100"], ["Quotation", "FIX is quoted as pesos per dollar, so a rise is a peso depreciation. The REER is defined the other way: a rise is a real appreciation."], ["Frequency", "FIX daily (business days); REER monthly"], ["Source", src("usdmxn") + "<br>" + src("reer")], ["Latest observation", `FIX ${lo("usdmxn")}; REER ${lo("reer")}`], ["Transformation", "None. Both series as published."]], keys: ["usdmxn", "reer"] },
    { id: "c-trade", n: 6, title: "Foreign trade in goods", text: tradeText,
      body: () => [key([["--series-1", "Exports"], ["--series-2", "Imports"]]), `<div class="chart" data-c="trade"></div>`, `<div class="sub">Monthly trade balance, US$ billions (above zero = surplus)</div>`, `<div class="chart short" data-c="bal"></div>`],
      charts: () => ({ trade: { yfmt: (v) => "$" + v, series: [
        { label: "Exports, 12 months", obs: der("exports_12m").obs, freq: "M", unit: " bn", d: 1 },
        { label: "Imports, 12 months", obs: der("imports_12m").obs, freq: "M", unit: " bn", d: 1, color: "--series-2" }] },
        bal: { bar: true, zeroLine: true, yfmt: (v) => v, series: [{ label: "Balance", obs: der("trade_balance_bn").obs, freq: "M", unit: " bn", d: 2, colorFn: (v) => v < 0 ? "--series-2" : "--series-1" }] } }),
      meta: () => [["Units", "Billions of US dollars (source publishes millions)"], ["Frequency", "Monthly"], ["Source", src("exports") + "; imports " + esc(raw("imports").code) + ", balance " + esc(raw("trade_balance").code)], ["Latest observation", lo("trade_balance")], ["Transformation", "Top: rolling 12 month sums of monthly exports and imports. Bottom: monthly balance. Both divided by 1,000."]], keys: ["exports", "imports", "trade_balance"] },
    { id: "c-unemp", n: 7, title: "Labour market: urban unemployment rate", text: unempText,
      body: () => [`<div class="chart" data-c="unemp"></div>`],
      charts: () => ({ unemp: { yfmt: pct, yMin: 0, series: [{ label: "Unemployment rate", obs: raw("unemployment").obs, freq: "M", unit: "%", d: 1 }] } }),
      meta: () => [["Units", "% of the economically active population in the 32 largest cities (urban aggregate)"], ["Frequency", "Monthly"], ["Source", src("unemployment")], ["Latest observation", lo("unemployment")], ["Transformation", "None. Rate as published by INEGI (original figures)."]], keys: ["unemployment"] },
    { id: "c-remit", n: 8, title: "Remittances from abroad", text: remitText,
      body: () => [`<div class="chart" data-c="remit"></div>`],
      charts: () => ({ remit: { yfmt: (v) => "$" + v, series: [{ label: "Remittances, 12 months", obs: der("remittances_12m").obs, freq: "M", unit: " bn", d: 1 }] } }),
      meta: () => [["Units", "Billions of US dollars (source publishes millions)"], ["Frequency", "Monthly"], ["Source", src("remittances")], ["Latest observation", lo("remittances")], ["Transformation", esc(der("remittances_12m").transformation)]], keys: ["remittances"] },
  ];

  function renderCards() {
    charts.splice(0).forEach((c) => c.destroy());
    $("#cards").innerHTML = CARDS.map((c) => `<article class="card" id="${c.id}">
      <span class="num">${c.n} of 8</span><h3>${esc(c.title)}</h3><p class="take">${esc(c.text())}</p>
      ${c.body().join("")}${metaBlock(c.meta(), c.keys)}</article>`).join("");
    CARDS.forEach((c) => Object.entries(c.charts()).forEach(([k, spec]) => makeChart(document.querySelector(`#${c.id} [data-c="${k}"]`), spec)));
  }

  // ---------- verification & log tables
  function renderVerify(ver) {
    const rows = Object.entries(DATA.series).map(([k, s]) => {
      const v = (ver || []).find((e) => e.series === k);
      const vk = v && v.value_key;
      const obs = vk ? der(vk).obs : s.obs;
      const date = v ? v.date : s.latest_date;
      const dashVal = v ? valueAt(obs, v.date) : s.latest_value;
      const dp = v && v.decimals != null ? v.decimals : 4;
      let verdict = `<span style="color:var(--text-muted)">Pending check</span>`;
      if (v && v.source_value != null && dashVal != null) {
        const ok = Math.abs(Number(dashVal.toFixed(dp)) - v.source_value) < 1e-9 || Math.abs(dashVal - v.source_value) < 0.5 * Math.pow(10, -dp) + 1e-9;
        verdict = ok ? `<span class="ok">\u2713 Match</span>` : `<span class="bad">\u2717 Differs</span>`;
      }
      const what = vk ? esc(der(vk).name) : esc(s.name);
      return `<tr><td>${what}${v && v.note ? `<br><span style="color:var(--text-muted);font-size:12px">${esc(v.note)}</span>` : ""}</td><td>${esc(s.provider === "bis" ? "BIS" : s.provider === "inegi" ? "INEGI" : "Banxico")} ${esc(s.code)}</td><td>${esc(period(date, s.freq))}</td>
        <td class="num">${dashVal == null ? "n/a" : fmt(dashVal, Math.max(dp, 2))}</td><td class="num">${v && v.source_value != null ? fmt(v.source_value, dp) : "n/a"}</td>
        <td>${verdict}${v && v.checked_on ? ` <span style="color:var(--text-muted)">(${esc(v.checked_on)})</span>` : ""}</td>
        <td><a href="${esc((v && v.source_url) || s.check_url)}" target="_blank" rel="noopener">source</a></td></tr>`;
    });
    $("#verifyTable").innerHTML = `<thead><tr><th>Series</th><th>Code</th><th>Period checked</th><th>Dashboard value</th><th>Published by source</th><th>Result</th><th></th></tr></thead><tbody>${rows.join("")}</tbody>`;
  }
  function renderLog(log) {
    const rows = (log || []).slice(0, 12).map((r) => `<tr><td>${esc(when(r.run_utc))}</td><td>${esc(r.trigger)}</td>
      <td class="${r.result === "success" ? "ok" : "bad"}">${r.result === "success" ? "✓ Success" : r.result === "partial" ? "⚠ Partial" : "✗ Failed"}</td>
      <td class="num">${r.series_ok} / ${r.series_total}</td><td class="num">${r.series_with_new_data}</td></tr>`);
    $("#logTable").innerHTML = `<thead><tr><th>Run time</th><th>Trigger</th><th>Result</th><th>Series fetched</th><th>Series with new data</th></tr></thead><tbody>${rows.join("") || `<tr><td colspan="5">No runs recorded yet.</td></tr>`}</tbody>`;
  }

  // ---------- boot
  const get = (u) => fetch(u, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
  function renderAll(ver, log) {
    $("#lastOk").textContent = when(DATA.last_successful_refresh_utc);
    $("#lastOk").title = DATA.last_successful_refresh_utc || "";
    $("#lastTry").textContent = when(DATA.last_attempt_utc);
    renderTiles(); renderCards(); renderVerify(ver); renderLog(log);
  }
  Promise.all([get("data.json"), get("verification.json"), get("refresh_log.json")]).then(([d, ver, log]) => {
    if (!d) { $("#lastOk").textContent = "waiting for the first refresh"; $("#lastTry").textContent = "n/a";
      $("#cards").innerHTML = `<div class="empty" style="grid-column:1/-1;height:160px">Data will appear after the first scheduled refresh runs.</div>`; return; }
    DATA = d; renderAll(ver, log);
    document.querySelectorAll(".toolbar button").forEach((b) => b.addEventListener("click", () => {
      document.querySelectorAll(".toolbar button").forEach((x) => x.classList.toggle("on", x === b));
      RANGE = b.dataset.range; renderCards();
    }));
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => renderAll(ver, log));
  });
})();
