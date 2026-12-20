import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchMarketData, type MarketDataSnapshot } from "./marketData.js";
import { runCrtAnalysis, type CrtAnalysisResult, type SessionName } from "./crtAgent.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_JSON_PATH = resolve(__dirname, "../../data/latest-scan.json");
const MAX_HISTORY = 30;

function detectSession(): SessionName {
  const override = process.env.SESSION?.trim().toUpperCase();
  if (override === "ASIA" || override === "LONDON" || override === "NYSE") {
    return override;
  }

  const nyHourStr = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    hour12: false,
  }).format(new Date());
  const nyHour = Number(nyHourStr) % 24;

  if (nyHour >= 18 || nyHour < 1) return "ASIA";
  if (nyHour >= 1 && nyHour < 7) return "LONDON";
  return "NYSE";
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function persistLatestScan(
  snapshot: MarketDataSnapshot,
  analysis: CrtAnalysisResult,
  subject: string
): Promise<void> {
  let existingHistory: Array<Record<string, unknown>> = [];
  try {
    const raw = await readFile(OUTPUT_JSON_PATH, "utf8");
    const parsed = JSON.parse(raw) as { history?: Array<Record<string, unknown>> };
    if (Array.isArray(parsed.history)) {
      existingHistory = parsed.history;
    }
  } catch {
    // First run or missing file — start fresh history
  }

  const entry = {
    session: analysis.session,
    verdict: analysis.verdict,
    fetchedAt: snapshot.fetchedAt,
    subject,
    briefing: analysis.briefing,
    assets: snapshot.assets,
  };

  const payload = {
    status: "live",
    latest: entry,
    history: [entry, ...existingHistory].slice(0, MAX_HISTORY),
  };

  await mkdir(dirname(OUTPUT_JSON_PATH), { recursive: true });
  await writeFile(OUTPUT_JSON_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(`[MarketPulse] Updated ${OUTPUT_JSON_PATH}`);
}

async function sendResendEmail(subject: string, briefing: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const toEmail = process.env.ALERT_TO_EMAIL;
  const fromEmail = process.env.ALERT_FROM_EMAIL;

  if (!apiKey || !toEmail || !fromEmail) {
    console.warn(
      "Skipping email delivery: RESEND_API_KEY, ALERT_TO_EMAIL, or ALERT_FROM_EMAIL is not set."
    );
    return;
  }

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 640px; margin: 0 auto; padding: 20px; color: #111827;">
      <h2 style="margin: 0 0 12px; font-size: 18px;">${escapeHtml(subject)}</h2>
      <pre style="white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #f3f4f6; padding: 16px; border-radius: 8px; line-height: 1.5; font-size: 13px;">${escapeHtml(briefing)}</pre>
      <p style="margin-top: 16px; font-size: 12px; color: #6b7280;">Generated automatically by MarketPulse CRT Scanner (Twelve Data + Gemini 2.5 Flash).</p>
    </div>
  `.trim();

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [toEmail],
      subject,
      text: briefing,
      html,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Resend API error (${response.status}): ${errText}`);
  }

  const result = (await response.json()) as { id?: string };
  console.log(`Email sent via Resend (id: ${result.id ?? "unknown"})`);
}

async function main(): Promise<void> {
  const session = detectSession();
  console.log(`[MarketPulse] Starting ${session} session CRT scan...`);

  const snapshot = await fetchMarketData();
  for (const asset of snapshot.assets) {
    console.log(
      `[MarketPulse] ${asset.label}: Price=${asset.currentPrice} | PDH=${asset.pdh} | PDL=${asset.pdl} | EQ50=${asset.dailyEquilibrium50} (${asset.priceLocation}) | Prev4H=${asset.prev4hHigh}/${asset.prev4hLow} | Sweep=${asset.liquiditySweep} | ATR14=${asset.atr14} | TodayRange=${asset.todayRange} (${asset.atrExhaustionPct}%)`
    );
  }

  const analysis = await runCrtAnalysis(snapshot, session);
  const subject = `[${analysis.session}] MarketPulse Verdict: ${analysis.verdict}`;

  console.log("\n" + subject);
  console.log("=".repeat(subject.length));
  console.log(analysis.briefing + "\n");

  await persistLatestScan(snapshot, analysis, subject);
  await sendResendEmail(subject, analysis.briefing);
}

main().catch((err) => {
  console.error("[MarketPulse] Scan failed:", err);
  process.exit(1);
});
