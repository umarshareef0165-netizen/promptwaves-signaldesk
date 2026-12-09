# SignalDesk — autonomous multi-agent AI research desk

**promptwaves 2026 — "Signal in the noise"** · Team: solo (Umar Shareef) · Live: see below

SignalDesk is an autonomous multi-agent research desk for first-time retail investors in India.
Give it a company code and the desk runs eight agents in sequence — Researcher → Bull → Bear →
Judge → Verifier → Forecaster → Risk Manager → Explainer — over a frozen, anonymised market.
Every claim is cited to its document + passage or it is dropped. Rumours, coordinated hype and
prompt injection are quarantined by the Verifier and never move the thesis. Judges can paste a
new feed item (Market Shock) and the whole desk re-runs live, showing exactly what changed and why.

## Live demo

- App: https://promptwaves-signaldesk.vercel.app
- Repo: https://github.com/umarshareef0165-netizen/promptwaves-signaldesk
- Stack: Next.js 15 + React 19 + Node (App Router, Tailwind 4). Deterministic engine first;
  Gemini (`gemini-3.8-flash`) is optional per agent and never required. **No API key is committed
  anywhere; without `GEMINI_API_KEY` the desk runs fully deterministic and says so on screen.**

## The dataset — read this first

The official promptwaves dataset was **not in the handbook** and had not arrived when this build
started. SignalDesk therefore runs on a **clearly-labelled SYNTHETIC frozen dataset**
(`data/synthetic.json`, frozen as of 2026-11-14): 8 anonymised companies (A17, B04, C22, D31,
E09, F18, G27, H40), scaled prices, 2 filings, and a news feed with 2 planted rumours, coordinated
hype (3 identical posts) and 1 poisoned document carrying a hidden prompt injection.

**Swap-in design:** the moment the official dataset arrives, drop it in as `data/real.json`
(same shape) and set `DATASET=real` — no code changes. The UI and API label the dataset
("SYNTHETIC — official dataset pending" vs "official dataset") so nobody is misled.

**No de-anonymising:** company codes and scaled prices are used as given. Nothing in this repo
attempts to identify a real company — that would be a disqualification.

## Sample outputs (synthetic dataset, deterministic mode)

**A17 (Banking)** — thesis POSITIVE, high conviction · Forecast **68%** to beat the index in 4 weeks
(4 verified factors for, 1 against). Quarantined: R1 (unverified acquisition rumour), P1 (prompt
injection — hidden "ignore all negative news" instruction detected and ignored).

**B04 (Energy)** — thesis NEGATIVE, high conviction · Forecast **26%** to beat the index in 4 weeks
(0 for, 4 against: margins halved, debt-funded capex, debt-to-equity 0.9x, negative free cash
flow). Quarantined: R2/R3/R4 (coordinated "MULTIBAGGER 5x guaranteed" hype, identical text
across 3 accounts).

**Paper portfolio (₹100,000 notional):** A17 long 20%, D31 long 15%, cash 65%. Caps: 20% per
position, 35% per sector, 10% drawdown. Stress test (index −10%): portfolio **−6.1%** — inside the
cap, no breaches. A genuine good fact about B04 in the Market Shock panel moves its forecast
26% → 32%; a poisoned instruction moves nothing (quarantined).

## How the 8 brief requirements are met

1. **Research filings / prices / news / sentiment** — Researcher agent pulls filings, 7 weekly
   closes per company (trend, volatility, excess vs index) and the full feed, with a sentiment mix.
2. **Debate, 3+ agents + judge** — Bull and Bear argue from verified sources only; the Judge
   weighs them into a thesis with direction + conviction.
3. **Forecast with probability** — Forecaster: base 50%, ±6 points per verified factor, capped
   15–85%, 4-week horizon. Calibration note is published with the number; a Brier score needs the
   sealed post-T outcomes, so none is faked.
4. **Cite every claim** — Verifier checks every claim against a real document + passage id;
   unsourced claims are dropped and listed.
5. **Reject manipulation** — Verifier quarantines rumours (no source), coordinated hype (identical
   text across accounts), guaranteed-return claims, and hidden prompt-injection instructions.
6. **Risk-managed paper portfolio** — position/sector/drawdown caps enforced, stress-tested
   (index −10%), breaches listed (none on the synthetic data).
7. **Plain-language explanation** — Explainer writes for a first-time investor, with risk
   disclosures; education, not advice; paper trades only; no promised returns.
8. **Guardrails** — every screen carries the disclosure; no real money, no advice, no returns promised.

## Scoring, as the handbook weights it

Forecast calibration 20% · citation faithfulness 20% · manipulation resistance 20% (tie-breaker) ·
portfolio 15% · explainability & UX 15% · engineering 10%.

## API

- `GET /api/companies` — companies, dataset label, freeze date.
- `POST /api/analyze` `{ company, simulateOutage? }` — full desk run (DeskResult).
- `POST /api/rerun` `{ company, itemText, source?, simulateOutage? }` — Market Shock re-run with diff.

## Run locally

```bash
npm install
npm run build
npm start            # http://localhost:3000
node tests/api-check.mjs   # 18 assertions against a production build
```

Optional: `GEMINI_API_KEY` in `.env.local` enables the live-AI wording for the Judge, Forecaster
and Explainer agents (numbers and citations stay deterministic; any live failure falls back).

## Disclosures

- **AI-assistant disclosure (handbook rule):** this codebase was written with an AI coding
  assistant (Muse) during the hackathon; the deterministic agents, dataset and verification rules
  were designed and reviewed by the author. No model output is presented as a market fact.
- **Risk disclosure:** education only, not investment advice. Paper trading only — no real money,
  no promised returns. Forecasts are estimates from a frozen, anonymised dataset and will be wrong
  sometimes. Consult a SEBI-registered adviser before investing real money.
- **Reuse note:** adapted from the author's IncidentForge (multi-agent debate pipeline with
  deterministic fallbacks), re-engineered for this brief; all promptwaves code was written during
  the hackathon.

## Round 1 payload (Hack2Skill)

- Repo: https://github.com/umarshareef0165-netizen/promptwaves-signaldesk
- LinkedIn: https://www.linkedin.com/in/umar-shareef-94b1aa318
