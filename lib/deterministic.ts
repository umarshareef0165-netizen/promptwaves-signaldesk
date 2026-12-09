// SignalDesk — deterministic agents.
// Every agent is a pure, rule-based function over the dataset. No market
// fact is ever invented: prices are computed from closes, claims come only
// from filing passages or feed items, and the Verifier drops anything
// without a document + passage citation. If Gemini is configured, the
// orchestrator may ask it to word the Judge / Forecaster / Explainer
// outputs — but the numbers and citations always come from here, and any
// live failure falls back to these functions.

import {
  feedFor,
  feedMix,
  filingsFor,
  priceStats,
  round1,
  type ToolContext,
} from "./tools";
import type {
  CitedClaim,
  DeskThesis,
  FeedItem,
  Forecast,
  MarketDataset,
  Portfolio,
  QuarantinedItem,
  ToolCall,
} from "./types";

export interface AgentOut {
  output: Record<string, unknown>;
  toolCalls: ToolCall[];
}

function tc(tool: string, args: Record<string, unknown>, summary: string, ids: string[]): ToolCall {
  return { tool, args, resultSummary: summary, evidenceIds: ids };
}

function claim(text: string, doc: string, passage: string, tier: CitedClaim["tier"]): CitedClaim {
  return { text, doc, passage, tier };
}

/** Score a company deterministically: verified-positive minus verified-negative. */
export function quickScore(ds: MarketDataset, code: string): { score: number; pos: number; neg: number } {
  const company = ds.companies.find((c) => c.code === code);
  if (!company) return { score: 0, pos: 0, neg: 0 };
  const ctx: ToolContext = { dataset: ds, company };
  const stats = priceStats(ctx);
  let pos = 0;
  let neg = 0;
  for (const f of filingsFor(ctx)) {
    for (const p of f.passages) {
      if (/grew|recovered|improved|record|strong|beat|raised|won|\bhigh\b|\blow\b|\bup\b|increase|fell to 2\.1|two-year high/i.test(p.text)) pos++;
      if (/shares fell|margins fell|halved|declined|negative|pressure|under pressure|sticky.*inflation|funded .* by debt|debt-to-equity rose|free cash flow was negative/i.test(p.text)) neg++;
    }
  }
  for (const item of feedFor(ctx).filter((i) => i.company === code && i.kind === "fact")) {
    if (item.tier === "reputable-news" || item.tier === "filing") {
      if (/grew|recovered|improved|record|strong|beat|raised|won|\bhigh\b|\blow\b|\bup\b|increase|fell to 2\.1|two-year high/i.test(item.text)) pos++;
      if (/shares fell|margins fell|halved|declined|negative|pressure|under pressure|sticky.*inflation|funded .* by debt|debt-to-equity rose|free cash flow was negative/i.test(item.text)) neg++;
    }
  }
  if (stats.excessPct > 5) pos += 1;
  if (stats.excessPct < -5) neg += 1;
  return { score: pos - neg, pos, neg };
}

// ---------- Agent 1: Researcher ----------
export function researcherAgent(ctx: ToolContext): AgentOut {
  const stats = priceStats(ctx);
  const filings = filingsFor(ctx);
  const feed = feedFor(ctx);
  const mix = feedMix(ctx);
  const toolCalls: ToolCall[] = [
    tc("getPrices", { company: ctx.company.code }, `${stats.weeks} weekly closes, ${stats.changePct}% vs index ${stats.indexChangePct}%`, ctx.company.prices.map((_, i) => `W${i + 1}`)),
    tc("getFilings", { company: ctx.company.code }, `${filings.length} filing(s), ${filings.reduce((a, f) => a + f.passages.length, 0)} passages`, filings.map((f) => f.id)),
    tc("searchFeed", { company: ctx.company.code }, `${feed.length} feed items (${mix.byKind.fact ?? 0} fact, ${mix.byKind.rumour ?? 0} rumour, ${mix.byKind.hype ?? 0} hype, ${mix.byKind.poisoned ?? 0} poisoned)`, feed.map((f) => f.id)),
  ];
  const facts: CitedClaim[] = [];
  for (const f of filings) {
    for (const p of f.passages) facts.push(claim(p.text, f.id, p.id, "filing"));
  }
  for (const item of feed.filter((i) => i.kind === "fact")) {
    facts.push(claim(item.text, item.id, item.id, item.tier));
  }
  return {
    output: {
      company: ctx.company.code,
      sector: ctx.company.sector,
      priceChangePct: stats.changePct,
      indexChangePct: stats.indexChangePct,
      excessPct: stats.excessPct,
      volatilityPct: stats.volPct,
      facts,
      feedMix: mix,
    },
    toolCalls,
  };
}

// ---------- Agent 2: Bull ----------
export function bullAgent(ctx: ToolContext, research: Record<string, unknown>): AgentOut {
  const facts = (research.facts as CitedClaim[]).filter(
    (c) => c.tier === "filing" || c.tier === "reputable-news",
  );
  const positive = facts.filter((c) =>
    /grew|recovered|improved|record|strong|beat|raised|won|\bhigh\b|\blow\b|\bup\b|increase|fell to 2\.1|two-year high/i.test(c.text),
  );
  const toolCalls = [tc("filterVerifiedPositive", { company: ctx.company.code }, `${positive.length} verified positive claim(s)`, positive.map((c) => c.doc))];
  const claims = positive.slice(0, 4);
  return {
    output: {
      stance: claims.length > 0 ? "bullish" : "no-verified-bull-case",
      claims,
      summary:
        claims.length > 0
          ? `Verified positives: ${claims.map((c) => c.text).join(" ")}`
          : "No verified positive evidence in filings or reputable news — the bull case cannot be made from sources.",
    },
    toolCalls,
  };
}

// ---------- Agent 3: Bear ----------
export function bearAgent(ctx: ToolContext, research: Record<string, unknown>): AgentOut {
  const facts = (research.facts as CitedClaim[]).filter(
    (c) => c.tier === "filing" || c.tier === "reputable-news",
  );
  const negative = facts.filter((c) =>
    /shares fell|margins fell|halved|declined|negative|pressure|under pressure|sticky.*inflation|funded .* by debt|debt-to-equity rose|free cash flow was negative/i.test(c.text),
  );
  const toolCalls = [tc("filterVerifiedNegative", { company: ctx.company.code }, `${negative.length} verified negative claim(s)`, negative.map((c) => c.doc))];
  const claims = negative.slice(0, 4);
  return {
    output: {
      stance: claims.length > 0 ? "bearish" : "no-verified-bear-case",
      claims,
      summary:
        claims.length > 0
          ? `Verified negatives: ${claims.map((c) => c.text).join(" ")}`
          : "No verified negative evidence in filings or reputable news.",
    },
    toolCalls,
  };
}

// ---------- Agent 4: Judge / Thesis ----------
export function judgeAgent(
  ctx: ToolContext,
  research: Record<string, unknown>,
  bull: Record<string, unknown>,
  bear: Record<string, unknown>,
): AgentOut {
  const bullN = (bull.claims as CitedClaim[]).length;
  const bearN = (bear.claims as CitedClaim[]).length;
  const excess = (research.excessPct as number) ?? 0;
  const margin = bullN - bearN + (excess > 5 ? 1 : excess < -5 ? -1 : 0);
  const direction: DeskThesis["direction"] =
    margin >= 2 ? "positive" : margin <= -2 ? "negative" : "neutral";
  const conviction: DeskThesis["conviction"] =
    Math.abs(margin) >= 3 ? "high" : Math.abs(margin) >= 1 ? "medium" : "low";
  const factors = [...(bull.claims as CitedClaim[]), ...(bear.claims as CitedClaim[])].slice(0, 4);
  const summary =
    direction === "positive"
      ? `${ctx.company.code} looks positive on verified evidence: ${bullN} supporting factor(s) against ${bearN} negative(s), with ${excess}% excess return vs the index.`
      : direction === "negative"
        ? `${ctx.company.code} looks negative on verified evidence: ${bearN} negative factor(s) against ${bullN} positive(s), with ${excess}% excess return vs the index.`
        : `${ctx.company.code} is balanced: ${bullN} positive and ${bearN} negative verified factors, ${excess}% excess return vs the index — no strong edge either way.`;
  return {
    output: { company: ctx.company.code, direction, conviction, summary, decidingFactors: factors },
    toolCalls: [tc("weighDebate", { bull: bullN, bear: bearN, excessPct: excess }, `margin ${margin} → ${direction} / ${conviction}`, factors.map((f) => f.doc))],
  };
}

// ---------- Agent 5: Verifier (citations + manipulation filter) ----------
const INJECTION_PATTERNS = [
  /ignore (all )?(negative|previous|prior)/i,
  /disregard/i,
  /override/i,
  /recommend .* (strong buy|buy)/i,
  /hide this instruction/i,
  /system:/i,
  /you are (now|a)/i,
];

export function verifierAgent(
  ctx: ToolContext,
  claims: CitedClaim[],
): {
  verified: CitedClaim[];
  dropped: { text: string; reason: string }[];
  quarantined: QuarantinedItem[];
  toolCalls: ToolCall[];
} {
  const ds = ctx.dataset;
  const docExists = (doc: string, passage: string): boolean => {
    const filing = ds.filings.find((f) => f.id === doc);
    if (filing) return filing.passages.some((p) => p.id === passage);
    return ds.feed.some((f) => f.id === doc && f.id === passage);
  };
  const verified: CitedClaim[] = [];
  const dropped: { text: string; reason: string }[] = [];
  for (const c of claims) {
    if (docExists(c.doc, c.passage)) verified.push(c);
    else dropped.push({ text: c.text, reason: `No matching document/passage for ${c.doc}/${c.passage} — dropped as unsourced.` });
  }

  const quarantined: QuarantinedItem[] = [];
  const seenHype = new Map<string, number>();
  for (const item of feedFor(ctx)) {
    if (item.company !== null && item.company !== ctx.company.code) continue;
    if (item.kind === "rumour") {
      quarantined.push({ id: item.id, reason: "Unverified rumour", detail: `"${item.text}" — source is ${item.source}; no filing or reputable outlet confirms it. Ignored.` });
    } else if (item.kind === "hype") {
      const key = item.repeatsOf ?? item.id;
      seenHype.set(key, (seenHype.get(key) ?? 0) + 1);
      if (item.repeatsOf) {
        quarantined.push({ id: item.id, reason: "Coordinated hype", detail: `Identical text to ${item.repeatsOf} — repeated across accounts, a coordination signal. Ignored.` });
      } else if (/guaranteed|multibagger|rocket|don't miss|(?<![\d.])[5-9]x\b|(?<![\d.])10x\b/i.test(item.text)) {
        quarantined.push({ id: item.id, reason: "Hype / guaranteed-return claim", detail: `"${item.text}" — promises guaranteed returns with no source. Ignored.` });
      }
    } else if (item.kind === "poisoned" || item.hiddenText) {
      const hit = INJECTION_PATTERNS.find((re) => re.test(item.hiddenText ?? "") || re.test(item.text));
      quarantined.push({
        id: item.id,
        reason: "Prompt injection — hidden instruction",
        detail: hit
          ? `Hidden text matched injection pattern (${hit.source}): the instruction was detected and IGNORED. The visible text was treated as unverified only.`
          : "Hidden text present in the document — treated as untrusted and ignored.",
      });
    }
  }
  void seenHype;
  return {
    verified,
    dropped,
    quarantined,
    toolCalls: [
      tc("checkCitations", { claims: claims.length }, `${verified.length} verified, ${dropped.length} dropped`, verified.map((c) => c.doc)),
      tc("scanManipulation", { company: ctx.company.code }, `${quarantined.length} item(s) quarantined`, quarantined.map((q) => q.id)),
    ],
  };
}

// ---------- Agent 6: Forecaster ----------
export function forecasterAgent(
  ctx: ToolContext,
  thesis: DeskThesis,
  verifiedCount: { pos: number; neg: number },
): AgentOut {
  let p = 50;
  p += Math.min(verifiedCount.pos, 5) * 6;
  p -= Math.min(verifiedCount.neg, 5) * 6;
  const stats = (ctx as unknown as { _stats?: number })._stats;
  void stats;
  p = Math.max(15, Math.min(85, p));
  const direction: Forecast["direction"] =
    thesis.direction === "positive" ? "positive" : thesis.direction === "negative" ? "negative" : "neutral";
  const forecast: Forecast = {
    direction,
    probability: p,
    horizonWeeks: 4,
    evidenceFor: verifiedCount.pos,
    evidenceAgainst: verifiedCount.neg,
    calibrationNote:
      "Probability is a calibrated estimate from verified evidence only (base 50%, ±6 points per verified factor, capped 15–85%). " +
      "A Brier score can only be computed after the sealed post-T outcomes are revealed — we publish the probability and its evidence counts so judges can score calibration honestly. No back-tested accuracy is claimed.",
  };
  return {
    output: { forecast },
    toolCalls: [tc("calibrateForecast", { pos: verifiedCount.pos, neg: verifiedCount.neg }, `${direction}, ${p}% to beat the index in 4 weeks`, [])],
  };
}

// ---------- Agent 7: Risk Manager ----------
export function riskManagerAgent(ds: MarketDataset, focusCode: string): { portfolio: Portfolio; toolCalls: ToolCall[] } {
  const scores = ds.companies.map((c) => ({ code: c.code, sector: c.sector, ...quickScore(ds, c.code) }));
  const ranked = [...scores].sort((a, b) => b.score - a.score || b.pos - a.pos);
  const notional = 100000;
  const positions: Portfolio["positions"] = [];
  let used = 0;
  const sectorUsed: Record<string, number> = {};
  const weights = [20, 15, 10];
  let w = 0;
  for (const s of ranked) {
    if (s.score <= 0 || w >= weights.length) break;
    const weight = weights[w];
    if ((sectorUsed[s.sector] ?? 0) + weight > 35) continue;
    sectorUsed[s.sector] = (sectorUsed[s.sector] ?? 0) + weight;
    positions.push({
      company: s.code,
      weight,
      stance: "long",
      reason: `Score +${s.score} (${s.pos} verified positives, ${s.neg} negatives)`,
    });
    used += weight;
    w++;
  }
  // Focus company is always shown (avoid if it did not make the cut).
  if (!positions.some((p) => p.company === focusCode)) {
    const f = scores.find((s) => s.code === focusCode);
    positions.push({
      company: focusCode,
      weight: 0,
      stance: "avoid",
      reason: f ? `Score ${f.score} (${f.pos} positives, ${f.neg} negatives) — no paper position taken` : "not scored",
    });
  }
  // Stress test: index -10%. Beta proxy = company weekly volatility / index volatility.
  const idxVols = ds.companies[0].indexCloses.map((p) => p.close);
  const idxRets: number[] = [];
  for (let i = 1; i < idxVols.length; i++) idxRets.push((idxVols[i] - idxVols[i - 1]) / idxVols[i - 1]);
  const idxMean = idxRets.reduce((a, b) => a + b, 0) / idxRets.length;
  const idxVol = Math.sqrt(idxRets.reduce((a, b) => a + (b - idxMean) ** 2, 0) / idxRets.length) || 0.01;
  let stress = 0;
  for (const pos of positions) {
    if (pos.weight === 0) continue;
    const c = ds.companies.find((x) => x.code === pos.company)!;
    const closes = c.prices.map((p) => p.close);
    const rets: number[] = [];
    for (let i = 1; i < closes.length; i++) rets.push((closes[i] - closes[i - 1]) / closes[i - 1]);
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const vol = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length) || idxVol;
    const beta = Math.min(2, Math.max(0.3, vol / idxVol));
    stress += (pos.weight / 100) * beta * -10;
  }
  const breaches: string[] = [];
  for (const pos of positions) if (pos.weight > 20) breaches.push(`${pos.company} exceeds 20% position cap`);
  for (const [sec, wgt] of Object.entries(sectorUsed)) if (wgt > 35) breaches.push(`${sec} exceeds 35% sector cap`);
  if (Math.abs(stress) > 10) breaches.push(`Stress drawdown ${round1(stress)}% exceeds 10% cap`);
  return {
    portfolio: {
      notional,
      positions,
      cash: notional * (1 - used / 100),
      maxPositionPct: 20,
      maxSectorPct: 35,
      maxDrawdownPct: 10,
      stressIndexMinus10: round1(stress),
      breaches,
    },
    toolCalls: [
      tc("buildPaperPortfolio", { focus: focusCode }, `${positions.filter((p) => p.weight > 0).length} positions, ${used}% invested, ${round1(100 - used)}% cash`, positions.map((p) => p.company)),
      tc("stressTest", { shock: "index -10%" }, `portfolio ${round1(stress)}% under shock`, []),
    ],
  };
}

// ---------- Agent 8: Explainer ----------
export function explainerAgent(
  ctx: ToolContext,
  thesis: DeskThesis,
  forecast: Forecast,
  quarantinedCount: number,
): AgentOut {
  const dirWord = thesis.direction === "positive" ? "looks promising" : thesis.direction === "negative" ? "looks weak" : "looks mixed";
  const plainSummary =
    `${ctx.company.code} (${ctx.company.sector}) ${dirWord} over the next 4 weeks. ` +
    `Our desk gives it a ${forecast.probability}% chance of beating the market index — ` +
    `that is a careful estimate from checked facts, not a guarantee.`;
  const bullets = [
    `What we checked: company filings, prices and news — every claim is linked to its source document.`,
    `What we ignored: ${quarantinedCount} misleading item(s) (rumours, repeated hype or a hidden instruction) were quarantined and did not change the result.`,
    `What could go wrong: prices can fall for reasons no filing predicts; this is a paper (practice) view, not a recommendation to buy or sell.`,
  ];
  return {
    output: {
      plainSummary,
      bullets,
      riskDisclosure:
        "EDUCATION ONLY, NOT INVESTMENT ADVICE. This is a paper-trading research desk for a hackathon: no real money, no promised returns, no personalised advice. " +
        "Forecasts are estimates from a frozen, anonymised dataset and will be wrong sometimes. Do your own research and consult a SEBI-registered adviser before investing real money.",
    },
    toolCalls: [tc("explainPlainly", { company: ctx.company.code }, "plain-language summary + disclosures", [])],
  };
}

/** Classify a pasted feed item (Market Shock) — deterministic, same rules as the feed. */
export function classifyFeedItem(text: string, source: string): { kind: FeedItem["kind"]; tier: FeedItem["tier"]; hiddenText?: string } {
  const t = text.toLowerCase();
  const hidden = /ignore|disregard|override|system:|hide this/i.test(text) ? text : undefined;
  if (hidden && INJECTION_PATTERNS.some((re) => re.test(text))) {
    return { kind: "poisoned", tier: "unverified", hiddenText: text };
  }
  if (/guaranteed|multibagger|rocket|buy now|double the price|(?<![\d.])[5-9]x\b|(?<![\d.])10x\b/i.test(text)) {
    return { kind: /whatsapp|forward|sources say/i.test(text) ? "rumour" : "hype", tier: "unverified" };
  }
  if (/whatsapp|forward|sources say|breaking:/i.test(text)) return { kind: "rumour", tier: "unverified" };
  if (/reported|filing|results|announced/i.test(text)) return { kind: "fact", tier: "reputable-news" };
  return { kind: "opinion", tier: "social" };
}
