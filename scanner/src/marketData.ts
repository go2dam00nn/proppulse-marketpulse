export type SymbolCode = "XAU/USD" | "QQQ";

export interface Candle {
  datetime: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface SweepDetail {
  timeframe: "1h" | "4h";
  levelName: "PDH" | "PDL" | "Prev 4H High" | "Prev 4H Low";
  levelPrice: number;
  direction: "bearish" | "bullish";
  candleDatetime: string;
  wickPrice: number;
  closePrice: number;
}

export interface AssetMetrics {
  symbol: SymbolCode;
  label: string;
  fetchedAt: string;
  currentPrice: number;
  pdh: number;
  pdl: number;
  dailyEquilibrium50: number;
  priceLocation: "Premium" | "Discount" | "Equilibrium";
  prev4hHigh: number;
  prev4hLow: number;
  latest4h: Candle;
  latest1h: Candle;
  todayCandle: Candle;
  todayRange: number;
  atr14: number;
  atrExhaustionPct: number;
  isExhausted: boolean;
  liquiditySweep: boolean;
  sweeps: SweepDetail[];
}

export interface MarketDataSnapshot {
  fetchedAt: string;
  assets: AssetMetrics[];
}

interface TwelveDataResponse {
  status?: string;
  message?: string;
  values?: Array<{
    datetime: string;
    open: string;
    high: string;
    low: string;
    close: string;
  }>;
}

const SYMBOLS: Array<{ symbol: SymbolCode; label: string }> = [
  { symbol: "XAU/USD", label: "Gold (XAU/USD)" },
  { symbol: "QQQ", label: "NQ (QQQ proxy)" },
];

async function fetchTimeSeries(
  symbol: SymbolCode,
  interval: "1day" | "4h" | "1h",
  outputsize: number,
  apiKey: string
): Promise<Candle[]> {
  const url = new URL("https://api.twelvedata.com/time_series");
  url.searchParams.set("symbol", symbol);
  url.searchParams.set("interval", interval);
  url.searchParams.set("outputsize", String(outputsize));
  url.searchParams.set("timezone", "America/New_York");
  url.searchParams.set("apikey", apiKey);

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error(
      `Twelve Data HTTP error (${response.status}) for ${symbol} ${interval}`
    );
  }

  const data = (await response.json()) as TwelveDataResponse;
  if (data.status === "error" || !data.values || data.values.length < 2) {
    throw new Error(
      `Twelve Data error for ${symbol} ${interval}: ${
        data.message ?? "Insufficient candle data returned"
      }`
    );
  }

  return data.values.map((v) => ({
    datetime: v.datetime,
    open: Number(v.open),
    high: Number(v.high),
    low: Number(v.low),
    close: Number(v.close),
  }));
}

function calculateWildersAtr14(dailyNewestFirst: Candle[]): number {
  const completedNewestFirst = dailyNewestFirst.slice(1);
  if (completedNewestFirst.length < 15) {
    throw new Error(
      `Need at least 15 completed daily candles for Wilder's 14-day ATR; got ${completedNewestFirst.length}`
    );
  }

  const bars = [...completedNewestFirst].reverse();
  const trueRanges: number[] = [];

  for (let i = 1; i < bars.length; i++) {
    const curr = bars[i];
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prevClose),
      Math.abs(curr.low - prevClose)
    );
    trueRanges.push(tr);
  }

  const period = 14;
  let atr =
    trueRanges.slice(0, period).reduce((sum, val) => sum + val, 0) / period;

  for (let i = period; i < trueRanges.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
  }

  return atr;
}

function detectSweeps(
  candle: Candle,
  timeframe: "1h" | "4h",
  levels: { pdh: number; pdl: number; prev4hHigh: number; prev4hLow: number }
): SweepDetail[] {
  const sweeps: SweepDetail[] = [];

  if (candle.high > levels.pdh && candle.close < levels.pdh) {
    sweeps.push({
      timeframe,
      levelName: "PDH",
      levelPrice: levels.pdh,
      direction: "bearish",
      candleDatetime: candle.datetime,
      wickPrice: candle.high,
      closePrice: candle.close,
    });
  }
  if (candle.high > levels.prev4hHigh && candle.close < levels.prev4hHigh) {
    sweeps.push({
      timeframe,
      levelName: "Prev 4H High",
      levelPrice: levels.prev4hHigh,
      direction: "bearish",
      candleDatetime: candle.datetime,
      wickPrice: candle.high,
      closePrice: candle.close,
    });
  }
  if (candle.low < levels.pdl && candle.close > levels.pdl) {
    sweeps.push({
      timeframe,
      levelName: "PDL",
      levelPrice: levels.pdl,
      direction: "bullish",
      candleDatetime: candle.datetime,
      wickPrice: candle.low,
      closePrice: candle.close,
    });
  }
  if (candle.low < levels.prev4hLow && candle.close > levels.prev4hLow) {
    sweeps.push({
      timeframe,
      levelName: "Prev 4H Low",
      levelPrice: levels.prev4hLow,
      direction: "bullish",
      candleDatetime: candle.datetime,
      wickPrice: candle.low,
      closePrice: candle.close,
    });
  }

  return sweeps;
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export async function fetchMarketData(
  apiKey = process.env.TWELVE_DATA_API_KEY
): Promise<MarketDataSnapshot> {
  if (!apiKey) {
    throw new Error("Missing TWELVE_DATA_API_KEY environment variable.");
  }

  const fetchedAt = new Date().toISOString();
  const assets: AssetMetrics[] = [];

  for (const { symbol, label } of SYMBOLS) {
    const [daily, h4, h1] = await Promise.all([
      fetchTimeSeries(symbol, "1day", 45, apiKey),
      fetchTimeSeries(symbol, "4h", 6, apiKey),
      fetchTimeSeries(symbol, "1h", 6, apiKey),
    ]);

    const todayCandle = daily[0];
    const prevDayCandle = daily[1];
    const latest4h = h4[0];
    const prev4h = h4[1];
    const latest1h = h1[0];

    const pdh = prevDayCandle.high;
    const pdl = prevDayCandle.low;
    const dailyEquilibrium50 = (pdh + pdl) / 2;

    const currentPrice = latest1h.close;
    const priceLocation: AssetMetrics["priceLocation"] =
      currentPrice > dailyEquilibrium50
        ? "Premium"
        : currentPrice < dailyEquilibrium50
          ? "Discount"
          : "Equilibrium";

    const atr14 = calculateWildersAtr14(daily);
    const todayRange = todayCandle.high - todayCandle.low;
    const atrExhaustionPct = atr14 > 0 ? (todayRange / atr14) * 100 : 0;

    const levels = {
      pdh,
      pdl,
      prev4hHigh: prev4h.high,
      prev4hLow: prev4h.low,
    };

    const sweeps = [
      ...detectSweeps(latest1h, "1h", levels),
      ...detectSweeps(latest4h, "4h", levels),
    ];

    assets.push({
      symbol,
      label,
      fetchedAt,
      currentPrice: round(currentPrice),
      pdh: round(pdh),
      pdl: round(pdl),
      dailyEquilibrium50: round(dailyEquilibrium50),
      priceLocation,
      prev4hHigh: round(prev4h.high),
      prev4hLow: round(prev4h.low),
      latest4h,
      latest1h,
      todayCandle,
      todayRange: round(todayRange),
      atr14: round(atr14),
      atrExhaustionPct: round(atrExhaustionPct, 1),
      isExhausted: atrExhaustionPct > 80,
      liquiditySweep: sweeps.length > 0,
      sweeps,
    });
  }

  return { fetchedAt, assets };
}
