getElementById("settings-saved-msg").textContent = "Settings saved.";
    setTimeout(() => (document.getElementById("settings-saved-msg").textContent = ""), 2500);
  });
  document.getElementById("reset-demo-btn").addEventListener("click", () => {
    saveJSON(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
    saveJSON(STORAGE_KEYS.trades, DEFAULT_TRADES);
    loadSettingsIntoForm();
    renderTrades();
    renderDashboard();
  });
}

initEvents();
loadSettingsIntoForm();
renderTrades();
renderJournal();const STORAGE_KEYS = {
  settings: "proppulse_settings_v2",
  trades: "proppulse_trades_v2",
  journal: "proppulse_journal_v2",
};

const DEFAULT_SETTINGS = {
  startingBalance: 100000,
  dailyLossLimit: 5000,
  maxDrawdownLimit: 10000,
  profitTarget: 10000,
  consistencyLimitPct: 20,
};

const DEFAULT_TRADES = [
  { id: "sample-1", date: "2026-12-16", symbol: "XAU/USD", direction: "LONG", session: "LONDON", pnl: 850, notes: "Sample: Swept PDL in Discount, BOS retest" },
  { id: "sample-2", date: "2026-12-17", symbol: "QQQ", direction: "SHORT", session: "NYSE", pnl: -320, notes: "Sample: Premature entry before 4H close" },
  { id: "sample-3", date: "2026-12-18", symbol: "XAU/USD", direction: "SHORT", session: "NYSE", pnl: 640, notes: "Sample: Swept Prev 4H High in Premium" },
];

const MINDSET_OPTIONS = [
  "Focused", "Calm", "Confident", "Anxious", "Tired",
  "Distracted", "Revenge Mode", "FOMO", "Overconfident",
];

let scanData = null;
let selectedSession = "ALL";
let intelView = "feed";
let intelDir = "ALL";
let intelClass = "ALL";
let intelSort = "recent";
let intelSearch = "";
let tradeFilter = "all";
let journalTab = "pre";
let activeMindsetTags = new Set(["Focused", "Calm"]);

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key, val) {
  localStorage.setItem(key, JSON.stringify(val));
}

function fmtMoney(n) {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(Math.round(n)).toLocaleString()}`;
}

function getSettings() {
  return { ...DEFAULT_SETTINGS, ...loadJSON(STORAGE_KEYS.settings, {}) };
}

function getTrades() {
  return loadJSON(STORAGE_KEYS.trades, DEFAULT_TRADES);
}

function computeStats(trades, settings) {
  const totalPnl = trades.reduce((s, t) => s + Number(t.pnl), 0);
  const balance = settings.startingBalance + totalPnl;
  const wins = trades.filter((t) => Number(t.pnl) > 0);
  const losses = trades.filter((t) => Number(t.pnl) < 0);
  const winRate = trades.length ? (wins.length / trades.length) * 100 : 0;

  const today = new Date().toISOString().slice(0, 10);
  const todayPnl = trades
    .filter((t) => t.date === today)
    .reduce((s, t) => s + Number(t.pnl), 0);
  const dailyLossUsed = Math.max(0, -todayPnl);
  const dailyLossLeft = Math.max(0, settings.dailyLossLimit - dailyLossUsed);

  const byDay = {};
  trades.forEach((t) => {
    byDay[t.date] = (byDay[t.date] || 0) + Number(t.pnl);
  });
  const dayCounts = {};
  trades.forEach((t) => {
    dayCounts[t.date] = (dayCounts[t.date] || 0) + 1;
  });

  const bestDay = Object.values(byDay).reduce((m, v) => Math.max(m, v), 0);
  const consistencyPct = totalPnl > 0 ? (bestDay / totalPnl) * 100 : 0;
  const profitProgressPct = settings.profitTarget > 0 ? (totalPnl / settings.profitTarget) * 100 : 0;

  let peak = settings.startingBalance;
  let running = settings.startingBalance;
  let maxDdUsed = 0;
  const curve = [{ label: "Start", balance: settings.startingBalance }];
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  sorted.forEach((t) => {
    running += Number(t.pnl);
    peak = Math.max(peak, running);
    maxDdUsed = Math.max(maxDdUsed, peak - running);
    curve.push({ label: t.date.slice(5), balance: running });
  });

  let maxConsecLosses = 0;
  let curLosses = 0;
  sorted.forEach((t) => {
    if (Number(t.pnl) < 0) {
      curLosses += 1;
      maxConsecLosses = Math.max(maxConsecLosses, curLosses);
    } else {
      curLosses = 0;
    }
  });

  const overtradeDays = Object.values(dayCounts).filter((c) => c > 3).length;

  let score = 100;
  const deductions = [];
  if (overtradeDays > 0) {
    const pts = Math.min(35, overtradeDays * 10);
    score -= pts;
    deductions.push({ text: `${overtradeDays} day(s) with >3 trades`, pts: -pts, level: "red" });
  }
  if (maxConsecLosses >= 3) {
    const pts = 15;
    score -= pts;
    deductions.push({ text: `${maxConsecLosses} consecutive losses detected`, pts: -pts, level: "red" });
  }
  if (consistencyPct > settings.consistencyLimitPct) {
    const pts = 10;
    score -= pts;
    deductions.push({ text: `Best day is ${consistencyPct.toFixed(1)}% of profit (> ${settings.consistencyLimitPct}% rule)`, pts: -pts, level: "amber" });
  }
  score = Math.max(0, score);

  return {
    totalPnl, balance, wins: wins.length, losses: losses.length, winRate,
    todayPnl, dailyLossUsed, dailyLossLeft, consistencyPct, profitProgressPct,
    maxDdUsed, curve, maxConsecLosses, overtradeDays, score, deductions,
  };
}

function renderEquityChart(curve) {
  const wrap = document.getElementById("equity-chart");
  const values = curve.map((p) => p.balance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(100, max - min);
  const w = 520;
  const h = 175;
  const pad = 16;

  const pts = curve.map((p, idx) => {
    const x = curve.length === 1 ? w / 2 : pad + (idx / (curve.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p.balance - min) / range) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  wrap.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" preserveAspectRatio="none">
      <line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}" stroke="#1e293b" stroke-width="1" />
      <polyline fill="none" stroke="#22d3ee" stroke-width="2.5" points="${pts.join(" ")}" />
      ${curve.map((p, idx) => {
        const [x, y] = pts[idx].split(",");
        return `<circle cx="${x}" cy="${y}" r="3.5" fill="#22d3ee" />`;
      }).join("")}
    </svg>
  `;
  document.getElementById("equity-range-label").textContent =
    `${fmtMoney(min)} – ${fmtMoney(max)}`;
}

function renderDashboard() {
  const settings = getSettings();
  const trades = getTrades();
  const st = computeStats(trades, settings);

  document.getElementById("kpi-balance").textContent = fmtMoney(st.balance);
  document.getElementById("kpi-pnl").textContent = `${st.totalPnl >= 0 ? "+" : ""}${fmtMoney(st.totalPnl)} total P&L`;
  document.getElementById("kpi-daily-left").textContent = fmtMoney(st.dailyLossLeft);
  const dailyPct = settings.dailyLossLimit ? (st.dailyLossUsed / settings.dailyLossLimit) * 100 : 0;
  document.getElementById("kpi-daily-used").textContent = `${dailyPct.toFixed(1)}% of limit used`;

  document.getElementById("kpi-consistency").textContent = `${st.consistencyPct.toFixed(0)}%`;
  document.getElementById("kpi-consistency-note").textContent =
    st.consistencyPct > settings.consistencyLimitPct
      ? `Above ${settings.consistencyLimitPct}% best-day rule`
      : `Within ${settings.consistencyLimitPct}% target`;

  document.getElementById("kpi-profit-pct").textContent = `${Math.max(0, st.profitProgressPct).toFixed(1)}%`;
  document.getElementById("kpi-profit-target").textContent = `Target: ${fmtMoney(settings.profitTarget)}`;

  // Discipline
  const label = st.score >= 85 ? "Strong" : st.score >= 65 ? "Solid" : "Needs Improvement";
  document.getElementById("dash-discipline-pill").textContent = `${st.score} / 100 · ${label}`;
  const dBar = document.getElementById("dash-discipline-bar");
  dBar.style.width = `${st.score}%`;
  dBar.className = `progress-fill ${st.score >= 85 ? "bg-green" : st.score >= 65 ? "bg-amber" : "bg-red"}`;

  const dedEl = document.getElementById("dash-deductions");
  dedEl.innerHTML = st.deductions.length
    ? st.deductions.map((d) => `<div class="alert-item alert-${d.level}">${d.text} <strong>(${d.pts}pts)</strong></div>`).join("")
    : `<div class="alert-item alert-green">No rule violations detected across your logged trades.</div>`;

  // Risk Meters
  const maxDdPct = settings.maxDrawdownLimit ? (st.maxDdUsed / settings.maxDrawdownLimit) * 100 : 0;
  document.getElementById("risk-meters").innerHTML = [
    { name: "Daily Drawdown Used", val: `${fmtMoney(st.dailyLossUsed)} / ${fmtMoney(settings.dailyLossLimit)}`, pct: dailyPct, cls: dailyPct > 80 ? "bg-red" : "bg-green" },
    { name: "Max Drawdown Used", val: `${fmtMoney(st.maxDdUsed)} / ${fmtMoney(settings.maxDrawdownLimit)}`, pct: maxDdPct, cls: maxDdPct > 80 ? "bg-red" : "bg-cyan" },
    { name: "Consistency Score", val: `${st.consistencyPct.toFixed(1)}% (Rule: ≤ ${settings.consistencyLimitPct}%)`, pct: Math.min(100, st.consistencyPct), cls: st.consistencyPct > settings.consistencyLimitPct ? "bg-amber" : "bg-green" },
    { name: "Profit Target Progress", val: `${Math.max(0, st.profitProgressPct).toFixed(1)}%`, pct: Math.min(100, Math.max(0, st.profitProgressPct)), cls: "bg-green" },
  ].map((m) => `
    <div>
      <div class="meter-label"><span>${m.name}</span><span class="muted">${m.val}</span></div>
      <div class="progress-track"><div class="progress-fill ${m.cls}" style="width:${Math.min(100, m.pct)}%"></div></div>
    </div>
  `).join("");

  renderEquityChart(st.curve);
  renderCoach(st, settings);
}

function renderCoach(st, settings) {
  const alerts = [];
  if (st.maxConsecLosses >= 3) {
    alerts.push({ cls: "alert-red", title: "Revenge Trading Risk", body: `You hit ${st.maxConsecLosses} consecutive losses. Step away after 3 losses in a row.` });
  }
  if (st.overtradeDays > 0) {
    alerts.push({ cls: "alert-amber", title: "Overtrading Warning", body: `${st.overtradeDays} trading day(s) exceeded 3 trades. Wait strictly for HTF CRT sweeps.` });
  }
  if (st.consistencyPct > settings.consistencyLimitPct) {
    alerts.push({ cls: "alert-amber", title: "Consistency Rule Alert", body: `Your best day accounts for ${st.consistencyPct.toFixed(1)}% of total profit (rule limit: ${settings.consistencyLimitPct}%).` });
  }
  if (!alerts.length) {
    alerts.push({ cls: "alert-green", title: "Discipline On Track", body: "No active drawdown, overtrading, or consistency rule breaches detected." });
  }
  document.getElementById("coach-alerts").innerHTML = alerts.map((a) => `
    <div class="alert-item ${a.cls}"><strong>${a.title}</strong><div class="muted" style="margin-top:4px;">${a.body}</div></div>
  `).join("");
}

function renderAssetCard(asset) {
  const sweepText = asset.liquiditySweep
    ? `YES (${(asset.sweeps || []).map((s) => `${s.timeframe} ${s.levelName}`).join(", ")})`
    : "NO";
  const exhClass = asset.isExhausted ? "text-red" : "text-green";
  return `
    <div class="asset-box">
      <div class="asset-top">
        <span class="asset-name">${asset.label}</span>
        <span class="badge ${asset.liquiditySweep ? "badge-trade" : "badge-pending"}">${asset.priceLocation}</span>
      </div>
      <div class="kv-row"><span class="kv-key">Price</span><strong>${asset.currentPrice}</strong></div>
      <div class="kv-row"><span class="kv-key">PDH / PDL</span><span>${asset.pdh} / ${asset.pdl}</span></div>
      <div class="kv-row"><span class="kv-key">50% Daily EQ</span><span>${asset.dailyEquilibrium50}</span></div>
      <div class="kv-row"><span class="kv-key">Prev 4H H / L</span><span>${asset.prev4hHigh} / ${asset.prev4hLow}</span></div>
      <div class="kv-row"><span class="kv-key">CRT Sweep</span><span>${sweepText}</span></div>
      <div class="kv-row"><span class="kv-key">ATR Exhaustion</span><span class="${exhClass}">${asset.atrExhaustionPct}% (${asset.todayRange} / ${asset.atr14})</span></div>
    </div>
  `;
}


function classifyAssetSignal(asset) {
  const assetClass = asset.symbol === "XAU/USD" ? "COMMODITY" : asset.symbol === "QQQ" ? "FUTURES" : "STOCKS";
  let dir = "NEU";
  if (asset.isExhausted) {
    dir = "WATCH";
  } else if (asset.liquiditySweep) {
    const bullish = (asset.sweeps || []).some((s) => s.direction === "bullish");
    const bearish = (asset.sweeps || []).some((s) => s.direction === "bearish");
    if (bullish && asset.priceLocation === "Discount") dir = "LONG";
    else if (bearish && asset.priceLocation === "Premium") dir = "SHORT";
    else dir = "WATCH";
  } else if (asset.priceLocation === "Discount" || asset.priceLocation === "Premium") {
    dir = "WATCH";
  }
  return { assetClass, dir };
}

function renderHeatmap(assets) {
  const el = document.getElementById("intel-heatmap");
  if (!el) return;
  if (!assets.length) {
    el.innerHTML = `<div class="muted">No asset signals match the current filter.</div>`;
    return;
  }
  el.innerHTML = assets.map((asset) => {
    const { assetClass, dir } = classifyAssetSignal(asset);
    const tileCls = dir === "LONG" ? "heat-long" : dir === "SHORT" ? "heat-short" : "heat-watch";
    const pct = Math.min(100, Math.max(0, Number(asset.atrExhaustionPct) || 0));
    const barCls = asset.isExhausted ? "bg-red" : pct > 60 ? "bg-amber" : "bg-green";
    return `
      <div class="heat-tile ${tileCls}">
        <div class="asset-top">
          <div>
            <div class="asset-name">${asset.label}</div>
            <div class="muted small">${assetClass} · ${asset.priceLocation}</div>
          </div>
          <span class="badge ${dir === "LONG" ? "badge-trade" : dir === "SHORT" ? "badge-sit" : "badge-amber"}">${dir}</span>
        </div>
        <div class="heat-big">${pct}% <span class="muted small" style="font-weight:500;">ATR used</span></div>
        <div class="progress-track"><div class="progress-fill ${barCls}" style="width:${pct}%"></div></div>
        <div class="kv-row"><span class="kv-key">Sweep Active</span><strong>${asset.liquiditySweep ? "YES" : "NO"}</strong></div>
        <div class="kv-row"><span class="kv-key">PDH / 50% EQ / PDL</span><span>${asset.pdh} / ${asset.dailyEquilibrium50} / ${asset.pdl}</span></div>
        <div class="kv-row"><span class="kv-key">Prev 4H H / L</span><span>${asset.prev4hHigh} / ${asset.prev4hLow}</span></div>
      </div>
    `;
  }).join("");
}

function renderMarketData() {
  const statusPill = document.getElementById("scan-status-pill");
  const dashBadge = document.getElementById("dash-verdict-badge");
  const dashMeta = document.getElementById("dash-scan-meta");
  const dashAssets = document.getElementById("dash-asset-cards");
  const intelAssets = document.getElementById("intel-assets");
  const intelBanner = document.getElementById("intel-banner");
  const intelSubject = document.getElementById("intel-briefing-subject");
  const intelText = document.getElementById("intel-briefing-text");
  const intelSentiment = document.getElementById("intel-sentiment-badge");
  const histBody = document.getElementById("intel-history-body");

  if (!scanData) return;

  const isAwaiting = scanData.status === "awaiting_first_scan";
  const latest = scanData.latest;
  const verdict = latest?.verdict || "PENDING";
  const badgeClass = verdict === "TRADE" ? "badge-trade" : verdict === "SIT ON HANDS" ? "badge-sit" : "badge-pending";

  statusPill.className = `pill ${verdict === "TRADE" ? "pill-green" : verdict === "SIT ON HANDS" ? "pill-red" : "pill-muted"}`;
  statusPill.textContent = isAwaiting ? "Awaiting API Keys" : `${latest.session}: ${verdict}`;

  dashBadge.className = `badge ${badgeClass}`;
  dashBadge.textContent = verdict;
  dashMeta.textContent = isAwaiting
    ? "Schema preview · Run GitHub Action for live prices"
    : `${latest.session} · ${new Date(latest.fetchedAt).toLocaleString()}`;

  const allAssets = latest?.assets || [];
  dashAssets.innerHTML = allAssets.map(renderAssetCard).join("");

  // Sentiment badge in Market Intel header
  if (intelSentiment) {
    const dirs = allAssets.map((a) => classifyAssetSignal(a).dir);
    if (isAwaiting) {
      intelSentiment.className = "badge badge-amber";
      intelSentiment.textContent = "AWAITING SCAN";
    } else if (dirs.every((d) => d === "LONG")) {
      intelSentiment.className = "badge badge-trade";
      intelSentiment.textContent = "BULLISH";
    } else if (dirs.every((d) => d === "SHORT")) {
      intelSentiment.className = "badge badge-sit";
      intelSentiment.textContent = "BEARISH";
    } else {
      intelSentiment.className = "badge badge-amber";
      intelSentiment.textContent = "MIXED";
    }
  }

  // Apply Market Intel search/direction/class/sort filters
  const q = intelSearch.trim().toLowerCase();
  let filteredAssets = allAssets.filter((asset) => {
    const { assetClass, dir } = classifyAssetSignal(asset);
    if (intelDir !== "ALL" && dir !== intelDir) return false;
    if (intelClass !== "ALL" && assetClass !== intelClass) return false;
    if (q) {
      const hay = `${asset.symbol} ${asset.label} ${asset.priceLocation} ${assetClass} ${dir}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (intelSort === "impact") {
    filteredAssets.sort((a, b) => (Number(b.atrExhaustionPct) || 0) - (Number(a.atrExhaustionPct) || 0));
  } else if (intelSort === "move") {
    filteredAssets.sort((a, b) => (Number(b.todayRange) || 0) - (Number(a.todayRange) || 0));
  }

  intelAssets.innerHTML = filteredAssets.length
    ? filteredAssets.map(renderAssetCard).join("")
    : `<div class="card muted">No signals match your current filters.</div>`;

  renderHeatmap(filteredAssets);

  if (isAwaiting) {
    intelBanner.style.display = "block";
    intelBanner.textContent = "Showing MarketPulse schema preview. Add TWELVE_DATA_API_KEY and GEMINI_API_KEY in GitHub Secrets and click ▶ Run Live Scan to populate live CRT signals.";
  } else {
    intelBanner.style.display = "none";
  }

  intelSubject.textContent = latest?.subject || "Latest briefing";
  intelText.textContent = latest?.briefing || "No briefing generated yet.";

  const history = (scanData.history || []).filter(
    (h) => selectedSession === "ALL" || h.session === selectedSession
  );
  histBody.innerHTML = history.length
    ? history.map((h) => {
        const g = (h.assets || []).find((a) => a.symbol === "XAU/USD");
        const qAsset = (h.assets || []).find((a) => a.symbol === "QQQ");
        return `
          <tr>
            <td><strong>${h.session}</strong></td>
            <td class="muted">${new Date(h.fetchedAt).toLocaleString()}</td>
            <td><span class="badge ${h.verdict === "TRADE" ? "badge-trade" : "badge-sit"}">${h.verdict}</span></td>
            <td>${g ? `${g.priceLocation} · ${g.atrExhaustionPct}% ATR` : "—"}</td>
            <td>${qAsset ? `${qAsset.priceLocation} · ${qAsset.atrExhaustionPct}% ATR` : "—"}</td>
          </tr>
        `;
      }).join("")
    : `<tr><td colspan="5" class="muted">No scans recorded for this filter yet.</td></tr>`;
}

function renderTrades() {
  const trades = getTrades();
  const wins = trades.filter((t) => Number(t.pnl) > 0).length;
  const losses = trades.filter((t) => Number(t.pnl) < 0).length;
  const totalPnl = trades.reduce((s, t) => s + Number(t.pnl), 0);

  document.getElementById("t-total").textContent = trades.length;
  document.getElementById("t-winrate").textContent = `${trades.length ? ((wins / trades.length) * 100).toFixed(1) : 0}%`;
  document.getElementById("t-pnl").textContent = `${totalPnl >= 0 ? "+" : ""}${fmtMoney(totalPnl)}`;
  document.getElementById("t-wl").textContent = `${wins} / ${losses}`;

  const filtered = trades.filter((t) => {
    if (tradeFilter === "win") return Number(t.pnl) > 0;
    if (tradeFilter === "loss") return Number(t.pnl) < 0;
    return true;
  }).sort((a, b) => b.date.localeCompare(a.date));

  const body = document.getElementById("trades-table-body");
  body.innerHTML = filtered.length
    ? filtered.map((t) => `
        <tr>
          <td>${t.date}</td>
          <td><strong>${t.symbol}</strong></td>
          <td>${t.direction}</td>
          <td>${t.session}</td>
          <td class="${Number(t.pnl) >= 0 ? "text-green" : "text-red"}"><strong>${Number(t.pnl) >= 0 ? "+" : ""}${fmtMoney(Number(t.pnl))}</strong></td>
          <td class="muted">${t.notes || ""}</td>
          <td><button class="icon-btn" data-delete-trade="${t.id}" title="Delete">✕</button></td>
        </tr>
      `).join("")
    : `<tr><td colspan="7" class="muted">No trades match this filter.</td></tr>`;
}

function renderJournal() {
  const dateInput = document.getElementById("journal-date");
  if (!dateInput.value) dateInput.value = new Date().toISOString().slice(0, 10);

  const all = loadJSON(STORAGE_KEYS.journal, {});
  const entry = all[`${dateInput.value}:${journalTab}`] || {
    tags: ["Focused", "Calm"],
    energy: 5,
    goals: "",
    notes: "",
  };
  activeMindsetTags = new Set(entry.tags || []);

  document.getElementById("mindset-tags").innerHTML = MINDSET_OPTIONS.map((tag) => `
    <button type="button" class="tab-chip ${activeMindsetTags.has(tag) ? "active" : ""}" data-mtag="${tag}">${tag}</button>
  `).join("");

  document.getElementById("energy-slider").value = entry.energy || 5;
  document.getElementById("energy-val").textContent = entry.energy || 5;
  document.getElementById("journal-goals").value = entry.goals || "";
  document.getElementById("journal-notes").value = entry.notes || "";
}

function loadSettingsIntoForm() {
  const s = getSettings();
  document.getElementById("set-balance").value = s.startingBalance;
  document.getElementById("set-daily-dd").value = s.dailyLossLimit;
  document.getElementById("set-max-dd").value = s.maxDrawdownLimit;
  document.getElementById("set-target").value = s.profitTarget;
  document.getElementById("set-consistency").value = s.consistencyLimitPct;
}

function switchView(viewName) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach((n) => n.classList.remove("active"));
  document.getElementById(`view-${viewName}`).classList.add("active");
  document.querySelector(`.nav-item[data-view="${viewName}"]`).classList.add("active");

  const titles = {
    dashboard: ["Dashboard", "Account risk, discipline score, and latest CRT session verdict"],
    market: ["Market Intel", "Live HTF Candle Range Theory scan from Twelve Data & Gemini 2.5 Flash"],
    trades: ["Trades", "Log, filter, and export your prop-firm executions"],
    journal: ["Trading Journal", "Pre-Session & Post-Session mindset check-ins"],
    coach: ["AI Coach", "Rules-based risk alerts and discipline diagnostics"],
    settings: ["Settings", "Configure your prop-firm account parameters"],
  };
  document.getElementById("page-title").textContent = titles[viewName][0];
  document.getElementById("page-subtitle").textContent = titles[viewName][1];
}

async function fetchLatestScan() {
  try {
    const res = await fetch(`./data/latest-scan.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    scanData = await res.json();
  } catch {
    scanData = {
      status: "awaiting_first_scan",
      latest: {
        session: "ASIA",
        verdict: "PENDING",
        fetchedAt: new Date().toISOString(),
        subject: "Awaiting first GitHub Actions scan",
        briefing: "Could not load ./data/latest-scan.json yet. Serve this site over HTTP (GitHub Pages / Cloudflare Pages / Vercel) and run the MarketPulse CRT Scanner workflow.",
        assets: [],
      },
      history: [],
    };
  }
  renderMarketData();
}

function initEvents() {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });
  document.querySelectorAll("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.jump));
  });

  // Session filter tabs
  document.getElementById("session-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-session]");
    if (!btn) return;
    selectedSession = btn.dataset.session;
    document.querySelectorAll("#session-tabs .tab-chip").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    renderMarketData();
  });

  // Trade filter
  
  // Market Intel parity controls (FEED/HEATMAP/HISTORY, search, direction, class, sort, refresh)
  document.getElementById("intel-view-tabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-iview]");
    if (!btn) return;
    intelView = btn.dataset.iview;
    document.querySelectorAll("#intel-view-tabs .tab-chip").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".intel-subview").forEach((sv) => sv.classList.remove("active"));
    document.getElementById(`intel-subview-${intelView}`)?.classList.add("active");
  });
  document.getElementById("intel-dir-filters")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-dir]");
    if (!btn) return;
    intelDir = btn.dataset.dir;
    document.querySelectorAll("#intel-dir-filters .tab-chip").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    renderMarketData();
  });
  document.getElementById("intel-class-filters")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-class]");
    if (!btn) return;
    intelClass = btn.dataset.class;
    document.querySelectorAll("#intel-class-filters .tab-chip").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    renderMarketData();
  });
  document.getElementById("intel-search")?.addEventListener("input", (e) => {
    intelSearch = e.target.value;
    renderMarketData();
  });
  document.getElementById("intel-sort")?.addEventListener("change", (e) => {
    intelSort = e.target.value;
    renderMarketData();
  });
  document.getElementById("refresh-scan-btn")?.addEventListener("click", async () => {
    const btn = document.getElementById("refresh-scan-btn");
    btn.textContent = "↻ Refreshing...";
    await fetchLatestScan();
    btn.textContent = "↻ Refresh Scan";
  });

  document.getElementById("trade-filter-group").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-filter]");
    if (!btn) return;
    tradeFilter = btn.dataset.filter;
    document.querySelectorAll("#trade-filter-group .tab-chip").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    renderTrades();
  });

  // Delete trade
  document.getElementById("trades-table-body").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-delete-trade]");
    if (!btn) return;
    const next = getTrades().filter((t) => t.id !== btn.dataset.deleteTrade);
    saveJSON(STORAGE_KEYS.trades, next);
    renderTrades();
    renderDashboard();
  });

  // Export CSV
  document.getElementById("export-csv-btn").addEventListener("click", () => {
    const rows = [["Date", "Symbol", "Direction", "Session", "PnL", "Notes"]];
    getTrades().forEach((t) => rows.push([t.date, t.symbol, t.direction, t.session, t.pnl, `"${(t.notes || "").replaceAll('"', '""')}"`]));
    const blob = new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "proppulse-trades.csv";
    a.click();
  });

  // Modal
  const modal = document.getElementById("trade-modal");
  const openModal = () => {
    document.getElementById("tr-date").value = new Date().toISOString().slice(0, 10);
    modal.classList.add("open");
  };
  const closeModal = () => modal.classList.remove("open");
  document.getElementById("open-log-trade-btn").addEventListener("click", openModal);
  document.getElementById("close-modal-btn").addEventListener("click", closeModal);
  document.getElementById("cancel-modal-btn").addEventListener("click", closeModal);
  document.getElementById("log-trade-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const trade = {
      id: `t-${Date.now()}`,
      date: document.getElementById("tr-date").value,
      symbol: document.getElementById("tr-symbol").value,
      direction: document.getElementById("tr-dir").value,
      session: document.getElementById("tr-session").value,
      pnl: Number(document.getElementById("tr-pnl").value),
      notes: document.getElementById("tr-notes").value.trim(),
    };
    const next = [...getTrades(), trade];
    saveJSON(STORAGE_KEYS.trades, next);
    e.target.reset();
    closeModal();
    renderTrades();
    renderDashboard();
  });

  // Journal
  document.querySelectorAll("[data-jtab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      journalTab = btn.dataset.jtab;
      document.querySelectorAll("[data-jtab]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderJournal();
    });
  });
  document.getElementById("journal-date").addEventListener("change", renderJournal);
  document.getElementById("energy-slider").addEventListener("input", (e) => {
    document.getElementById("energy-val").textContent = e.target.value;
  });
  document.getElementById("mindset-tags").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mtag]");
    if (!btn) return;
    const tag = btn.dataset.mtag;
    if (activeMindsetTags.has(tag)) activeMindsetTags.delete(tag);
    else activeMindsetTags.add(tag);
    btn.classList.toggle("active");
  });
  document.getElementById("save-journal-btn").addEventListener("click", () => {
    const key = `${document.getElementById("journal-date").value}:${journalTab}`;
    const all = loadJSON(STORAGE_KEYS.journal, {});
    all[key] = {
      tags: [...activeMindsetTags],
      energy: Number(document.getElementById("energy-slider").value),
      goals: document.getElementById("journal-goals").value,
      notes: document.getElementById("journal-notes").value,
    };
    saveJSON(STORAGE_KEYS.journal, all);
    document.getElementById("journal-saved-msg").textContent = "Saved locally.";
    setTimeout(() => (document.getElementById("journal-saved-msg").textContent = ""), 2500);
  });

  // Settings
  document.getElementById("save-settings-btn").addEventListener("click", () => {
    saveJSON(STORAGE_KEYS.settings, {
      startingBalance: Number(document.getElementById("set-balance").value),
      dailyLossLimit: Number(document.getElementById("set-daily-dd").value),
      maxDrawdownLimit: Number(document.getElementById("set-max-dd").value),
      profitTarget: Number(document.getElementById("set-target").value),
      consistencyLimitPct: Number(document.getElementById("set-consistency").value),
    });
    renderDashboard();
    document.
renderDashboard();
fetchLatestScan();

