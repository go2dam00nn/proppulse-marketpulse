# PropPulse + MarketPulse CRT (100% Free Stack)

A complete, self-contained replacement for your Base44 **PropPulse** + **MarketPulse** setup—running with **zero paid plans, zero database fees, and no credit card required**.

## Chosen Free Stack (Why)

- **Hosting:** **GitHub Pages** (free on public repos, or **Cloudflare Pages** / **Vercel Hobby** free tier if you want a **private** repo). Zero build step required — `index.html`, `styles.css`, `app.js`, and `data/latest-scan.json` serve straight from the repo root.
- **Always-on CRT Agent:** **GitHub Actions** (3×/day cron for `ASIA`, `LONDON`, `NYSE` + manual `workflow_dispatch`). Each run writes `data/latest-scan.json` and commits it back to the repo so your dashboard updates automatically with zero database!
- **Journal & Trade Log Storage:** Browser `localStorage` with one-click **CSV Export** (100% private and free).

## Project Structure

- `index.html` — PropPulse + MarketPulse dark-mode dashboard
- `styles.css` — Navy-slate / cyan / emerald / amber / red theme
- `app.js` — Trades, journal, discipline score, equity curve, CRT loader
- `data/latest-scan.json` — Auto-updated by GitHub Actions after every CRT scan
- `scanner/src/marketData.ts` — Twelve Data 1D/4H/1H + CRT sweep + Wilder's 14D ATR
- `scanner/src/crtAgent.ts` — Gemini 2.5 Flash CRT analyst
- `scanner/src/runScan.ts` — Runner: updates JSON + sends Resend email
- `.github/workflows/marketpulse.yml` — Scheduled ASIA/LONDON/NYSE + manual run
- `AI_AGENT_INSTRUCTIONS.txt` — Exact CRT analyst prompt

## Add Repository Secrets

In GitHub → **Settings → Secrets and variables → Actions → New repository secret**, add:
- `TWELVE_DATA_API_KEY` — from Twelve Data (free tier)
- `GEMINI_API_KEY` — from Google AI Studio (free tier)
- `RESEND_API_KEY` — optional, from Resend (free tier, 100 emails/day)
- `ALERT_TO_EMAIL` — optional destination email
- `ALERT_FROM_EMAIL` — optional verified sender in Resend

## Run Your First Live Scan

Open **Actions → MarketPulse CRT Scanner → Run workflow**. Once complete, `data/latest-scan.json` updates automatically and your dashboard displays the live CRT levels and Gemini verdict.

## Keep Base44 Until Verified

Do **not** delete your PropPulse app on Base44 until you have verified the live site and a successful GitHub Actions scan.
