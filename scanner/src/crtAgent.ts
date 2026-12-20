import { GoogleGenAI } from "@google/genai";
import type { MarketDataSnapshot } from "./marketData.js";

export type SessionName = "ASIA" | "LONDON" | "NYSE";

const CRT_SYSTEM_PROMPT = `You are a disciplined CRT (Candle Range Theory) and liquidity analyst for Gold (XAU/USD) and NQ (QQQ proxy). I enter on lower-timeframe liquidity sweeps followed by a BOS retest. Grade whether the upcoming session is worth trading based strictly on HTF confluence:
- CRT Sweep: Has price recently swept PDH/PDL or a Prev 4H High/Low and closed back inside? (High probability)
- Equilibrium: Does the sweep align with Premium (for shorts) or Discount (for longs)?
- Draw on Liquidity (DOL): Is there clean space to the opposing 4H/1D high or low, or is price trapped in an inside-bar range?
- Exhaustion: If Today's Range is over 80% of the 14-day ATR, downgrade to NO TRADE due to exhaustion.

Output a concise briefing:
1. Session Verdict: TRADE or SIT ON HANDS
2. Gold (XAU/USD): YES/NO | Bias | Sweep status & Draw on Liquidity target
3. NQ (QQQ): YES/NO | Bias | Sweep status & Draw on Liquidity target
4. Specific HTF levels (PDH/PDL, 4H H/L, 50% EQ) to watch for a BOS retest.`;

export interface CrtAnalysisResult {
  session: SessionName;
  verdict: "TRADE" | "SIT ON HANDS";
  briefing: string;
}

export async function runCrtAnalysis(
  snapshot: MarketDataSnapshot,
  session: SessionName,
  apiKey = process.env.GEMINI_API_KEY
): Promise<CrtAnalysisResult> {
  if (!apiKey) {
    throw new Error("Missing GEMINI_API_KEY environment variable.");
  }

  const ai = new GoogleGenAI({ apiKey });

  const userPrompt = [
    `Upcoming Session: ${session}`,
    `Snapshot Timestamp (UTC): ${snapshot.fetchedAt}`,
    ``,
    `Calculated HTF Market Data (JSON):`,
    JSON.stringify(snapshot.assets, null, 2),
    ``,
    `Provide the concise 4-point CRT briefing strictly from these figures.`,
  ].join("\n");

  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: userPrompt,
    config: {
      systemInstruction: CRT_SYSTEM_PROMPT,
      temperature: 0.2,
    },
  });

  const briefing = response.text?.trim();
  if (!briefing) {
    throw new Error("Gemini returned an empty CRT briefing.");
  }

  const upper = briefing.toUpperCase();
  const verdict: "TRADE" | "SIT ON HANDS" = upper.includes(
    "SESSION VERDICT: TRADE"
  )
    ? "TRADE"
    : "SIT ON HANDS";

  return { session, verdict, briefing };
}
