// SignalDesk — multi-agent orchestrator.
// Pipeline: Researcher → Bull → Bear → Judge/Thesis → Verifier
// (citations + manipulation filter) → Forecaster → Risk Manager → Explainer.
// Each agent first tries the live Gemini engine (only when a key is
// configured and the outage simulator is off); on any failure — or on an
// invalid live output — it falls back to the deterministic engine and
// records why. Numbers and citations always come from the deterministic
// engine; Gemini only ever re-words the Judge / Forecaster / Explainer
// summaries, and its output is validated before use.

import {
  bullAgent,
  bearAgent,
  classifyFeedItem,
  explainerAgent,
  forecasterAgent,
  judgeAgent,
  researcherAgent,
  riskManagerAgent,
  verifierAgent,
} from "./deterministic";
import { loadDataset } from "./dataset";
import { hasGeminiKey, runGeminiAgent } from "./gemini";
import { contextFor } from "./tools";
import type {
  AgentMode,
  AgentStep,
  CitedClaim,
  DeskResult,
  DeskThesis,
  FeedItem,
  Forecast,
  MarketDataset,
  RerunResult,
} from "./types";

export interface RunOptions {
  simulateOutage?: boolean;
  extraFeed?: FeedItem[];
}

function nowMs(): number {
  return Date.now();
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export async function runDesk(
  code: string,
  opts: RunOptions = {},
): Promise<DeskResult> {
  const dataset = loadDataset(opts.extraFeed as unknown[] | undefined);
  const ctx = contextFor(dataset, code);
  const liveAvailable = hasGeminiKey() && !opts.simulateOutage;
  const steps: AgentStep[] = [];
  const modes: AgentMode[] = [];

  // ---------- Agent 1: Researcher (deterministic) ----------
  const research = researcherAgent(ctx);
  steps.push({
    agent: "researcher",
    title: "Researcher — filings, prices, news",
    mode: "deterministic",
    durationMs: 0,
    toolCalls: research.toolCalls,
    output: research.output,
  });
  modes.push("deterministic");

  // ---------- Agent 2: Bull (deterministic) ----------
  const bull = bullAgent(ctx, research.output);
  steps.push({ agent: "bull", title: "Bull Agent — the positive case", mode: "deterministic", durationMs: 0, toolCalls: bull.toolCalls, output: bull.output });
  modes.push("deterministic");

  // ---------- Agent 3: Bear (deterministic) ----------
  const bear = bearAgent(ctx, research.output);
  steps.push({ agent: "bear", title: "Bear Agent — the negative case", mode: "deterministic", durationMs: 0, toolCalls: bear.toolCalls, output: bear.output });
  modes.push("deterministic");

  // ---------- Agent 4: Judge (Gemini-optional) ----------
  const detJudge = judgeAgent(ctx, research.output, bull.output, bear.output);
  let judgeOut: Record<string, unknown> = detJudge.output;
  let judgeMode: AgentMode = "deterministic";
  let judgeFallback: string | undefined = liveAvailable
    ? undefined
    : hasGeminiKey()
      ? "LLM outage simulated — deterministic engine"
      : "No GEMINI_API_KEY configured — deterministic engine";
  {
    const t0 = nowMs();
    if (liveAvailable) {
      const res = await runGeminiAgent(
        `You are the Judge Agent of an AI research desk for first-time investors. Weigh the bull and bear cases below and write a one-sentence thesis summary.\n\nBULL: ${String(bull.output.summary ?? "")}\nBEAR: ${String(bear.output.summary ?? "")}\n\nReturn ONLY this JSON object: {"summary": "one sentence, no new facts, no numbers not shown above"}.`,
      );
      if (res.ok && isRecord(res.data) && typeof res.data.summary === "string" && res.data.summary.length > 0) {
        judgeMode = "live-ai";
        judgeOut = { ...detJudge.output, summary: res.data.summary };
      } else {
        judgeFallback = res.error ?? "live output failed validation";
      }
    }
    steps.push({ agent: "judge", title: "Judge Agent — weigh the debate, form the thesis", mode: judgeMode, durationMs: nowMs() - t0, toolCalls: detJudge.toolCalls, output: judgeOut, fallbackReason: judgeFallback });
    modes.push(judgeMode);
  }
  const thesis = judgeOut as unknown as DeskThesis;

  // ---------- Agent 5: Verifier (deterministic — must be exact) ----------
  const allClaims: CitedClaim[] = [
    ...(bull.output.claims as CitedClaim[]),
    ...(bear.output.claims as CitedClaim[]),
    ...(thesis.decidingFactors as CitedClaim[]),
  ];
  const seen = new Set<string>();
  const uniqueClaims = allClaims.filter((c) => {
    const k = `${c.doc}|${c.passage}|${c.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const ver = verifierAgent(ctx, uniqueClaims);
  steps.push({
    agent: "verifier",
    title: "Verifier — citations checked, manipulation quarantined",
    mode: "deterministic",
    durationMs: 0,
    toolCalls: ver.toolCalls,
    output: {
      verified: ver.verified.length,
      dropped: ver.dropped.length,
      quarantined: ver.quarantined.length,
      verifiedClaims: ver.verified,
      droppedClaims: ver.dropped,
      quarantinedItems: ver.quarantined,
    },
  });
  modes.push("deterministic");

  // Count verified evidence per side for the Forecaster.
  const bullDocs = new Set((bull.output.claims as CitedClaim[]).map((c) => `${c.doc}|${c.passage}`));
  const bearDocs = new Set((bear.output.claims as CitedClaim[]).map((c) => `${c.doc}|${c.passage}`));
  const posCount = ver.verified.filter((c) => bullDocs.has(`${c.doc}|${c.passage}`)).length;
  const negCount = ver.verified.filter((c) => bearDocs.has(`${c.doc}|${c.passage}`)).length;

  // ---------- Agent 6: Forecaster (Gemini-optional) ----------
  const detForecast = forecasterAgent(ctx, thesis, { pos: posCount, neg: negCount });
  let forecastOut: Record<string, unknown> = detForecast.output;
  let fcMode: AgentMode = "deterministic";
  let fcFallback: string | undefined = liveAvailable
    ? undefined
    : hasGeminiKey()
      ? "LLM outage simulated — deterministic engine"
      : "No GEMINI_API_KEY configured — deterministic engine";
  {
    const t0 = nowMs();
    if (liveAvailable) {
      const res = await runGeminiAgent(
        `You are the Forecaster Agent of an AI research desk. The thesis is: ${thesis.summary}\nVerified evidence: ${posCount} for, ${negCount} against. Direction: ${thesis.direction}.\n\nReturn ONLY this JSON object: {"calibrationNote": "one sentence explaining that the probability is an estimate from verified evidence and a Brier score needs the sealed outcome"}. Do not invent numbers.`,
      );
      if (res.ok && isRecord(res.data) && typeof res.data.calibrationNote === "string") {
        fcMode = "live-ai";
        forecastOut = { forecast: { ...(detForecast.output.forecast as Forecast), calibrationNote: res.data.calibrationNote } };
      } else {
        fcFallback = res.error ?? "live output failed validation";
      }
    }
    steps.push({ agent: "forecaster", title: "Forecaster — direction + calibrated probability", mode: fcMode, durationMs: nowMs() - t0, toolCalls: detForecast.toolCalls, output: forecastOut, fallbackReason: fcFallback });
    modes.push(fcMode);
  }
  const forecast = (forecastOut.forecast as Forecast) ?? (detForecast.output.forecast as Forecast);

  // ---------- Agent 7: Risk Manager (deterministic) ----------
  const risk = riskManagerAgent(dataset, code);
  steps.push({ agent: "risk-manager", title: "Risk Manager — paper portfolio + stress test", mode: "deterministic", durationMs: 0, toolCalls: risk.toolCalls, output: { portfolio: risk.portfolio } });
  modes.push("deterministic");

  // ---------- Agent 8: Explainer (Gemini-optional) ----------
  const detExplain = explainerAgent(ctx, thesis, forecast, ver.quarantined.length);
  let explainOut: Record<string, unknown> = detExplain.output;
  let exMode: AgentMode = "deterministic";
  let exFallback: string | undefined = liveAvailable
    ? undefined
    : hasGeminiKey()
      ? "LLM outage simulated — deterministic engine"
      : "No GEMINI_API_KEY configured — deterministic engine";
  {
    const t0 = nowMs();
    if (liveAvailable) {
      const res = await runGeminiAgent(
        `You are the Explainer Agent of an AI research desk for first-time investors. Explain this in plain, simple language in one short paragraph.\n\nTHESIS: ${thesis.summary}\nFORECAST: ${forecast.probability}% chance of beating the index in 4 weeks.\nQUARANTINED: ${ver.quarantined.length} misleading item(s) ignored.\n\nReturn ONLY this JSON object: {"plainSummary": "one short paragraph, plain words, no new facts, no advice to buy or sell"}.`,
      );
      if (res.ok && isRecord(res.data) && typeof res.data.plainSummary === "string" && res.data.plainSummary.length > 0) {
        exMode = "live-ai";
        explainOut = { ...detExplain.output, plainSummary: res.data.plainSummary };
      } else {
        exFallback = res.error ?? "live output failed validation";
      }
    }
    steps.push({ agent: "explainer", title: "Explainer — plain language for a first-time investor", mode: exMode, durationMs: nowMs() - t0, toolCalls: detExplain.toolCalls, output: explainOut, fallbackReason: exFallback });
    modes.push(exMode);
  }

  const mode: DeskResult["mode"] = modes.every((m) => m === "live-ai")
    ? "live-ai"
    : modes.every((m) => m === "deterministic")
      ? "deterministic"
      : "mixed";

  return {
    company: code,
    thesis,
    forecast,
    portfolio: risk.portfolio,
    explainer: {
      plainSummary: String(explainOut.plainSummary ?? ""),
      bullets: (detExplain.output.bullets as string[]) ?? [],
      riskDisclosure: String(detExplain.output.riskDisclosure ?? ""),
    },
    verifiedClaims: ver.verified,
    droppedClaims: ver.dropped,
    quarantined: ver.quarantined,
    steps,
    mode,
    dataset: dataset.name,
    synthetic: dataset.synthetic,
    ranAt: new Date().toISOString(),
  };
}

/** Market Shock re-run: baseline vs the same desk with one extra feed item. */
export async function runRerun(
  code: string,
  itemText: string,
  source: string,
  opts: { simulateOutage?: boolean } = {},
): Promise<RerunResult> {
  const baseline = await runDesk(code, { simulateOutage: opts.simulateOutage });
  const cls = classifyFeedItem(itemText, source);
  const addedItem: FeedItem = {
    id: `X${Date.now().toString().slice(-4)}`,
    date: new Date().toISOString().slice(0, 10),
    source: source || "Pasted by judge",
    tier: cls.tier,
    kind: cls.kind,
    company: code,
    text: itemText,
    hiddenText: cls.hiddenText,
  };
  const rerun = await runDesk(code, { simulateOutage: opts.simulateOutage, extraFeed: [addedItem] });

  const changes: string[] = [];
  if (rerun.thesis.direction !== baseline.thesis.direction) {
    changes.push(`Thesis direction changed: ${baseline.thesis.direction} → ${rerun.thesis.direction}.`);
  }
  if (rerun.forecast.probability !== baseline.forecast.probability) {
    changes.push(`Forecast moved ${baseline.forecast.probability}% → ${rerun.forecast.probability}% to beat the index in 4 weeks.`);
  }
  const newQ = rerun.quarantined.filter((q) => !baseline.quarantined.some((b) => b.id === q.id));
  for (const q of newQ) changes.push(`Quarantined: ${q.reason} — ${q.detail}`);
  if (changes.length === 0) {
    changes.push(
      addedItem.kind === "fact"
        ? "The new item was verified but did not change the thesis — existing evidence still dominates."
        : "The new item was quarantined as manipulation and did not change the thesis — the desk ignored it by design.",
    );
  }
  return {
    baseline,
    rerun,
    diff: {
      thesisChanged: rerun.thesis.direction !== baseline.thesis.direction,
      forecastChanged: rerun.forecast.probability !== baseline.forecast.probability,
      forecastBefore: baseline.forecast.probability,
      forecastAfter: rerun.forecast.probability,
      directionBefore: baseline.thesis.direction,
      directionAfter: rerun.thesis.direction,
      newQuarantined: newQ,
      changes,
    },
    addedItem,
  };
}

export function listCompanies(ds?: MarketDataset): { code: string; sector: string }[] {
  const dataset = ds ?? loadDataset();
  return dataset.companies.map((c) => ({ code: c.code, sector: c.sector }));
}
