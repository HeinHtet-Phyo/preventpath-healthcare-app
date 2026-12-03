# 🏥 PreventPath — NHS Preventive Care Navigator

[![CI](https://github.com/HeinHtet-Phyo/preventpath-healthcare-app/actions/workflows/ci.yml/badge.svg)](https://github.com/HeinHtet-Phyo/preventpath-healthcare-app/actions/workflows/ci.yml)

> **VibeHack London 2026 · Track 1: Health Impact · Z.AI × Orbit Builder Workflow Award**
>
> 🥈 **2nd place at VibeHack London (UCL)**

### My part (HeinHtet-Phyo)

PreventPath was built by a team of three at VibeHack London 2026 (2nd place). I worked across the backend (Node/TypeScript API and rules engine), the frontend (the Preventive Care UI) and the AI layer (Z.ai GLM-5.1 rendering and guardrails). During the hackathon I worked on a teammate's laptop, so my commits appear under my teammates' git names.

I also rewrote this README for the submission, added the [Z.ai / GLM-5.1 section](#-zai--glm-51-integration) and prepared the Orbit submission package.

**PreventPath turns "I have some numbers and questions" into "here is the specific thing you can do tomorrow, and here is where to do it."**

Built on `glm-5.1` (Z.ai) as the patient-language layer over a deterministic clinical engine — friendly like an NHS navigator, careful like a clinical tool should be (it is a prototype, not a medical device).

---

## 🎯 The Problem

Preventive care in the NHS is genuinely good — free pharmacy BP checks for 40+, the NHS Health Check programme, ICB-funded screening, walk-in services. **But most people don't know any of it exists or what they qualify for.**

They don't know whether their symptoms are urgent, what's worth telling a GP, where the nearest pharmacy that does a BP check is, or how long they'll wait. They land on the NHS website and bounce off because the navigation is built for the system, not for them.

Any tool that tries to fix this has to be **defensibly safe**. It can't invent diagnoses, fabricate risk percentages, or personalise area-level data into a fake personal prediction. The minute it does, it stops being preventive care and starts being a liability.

---

## 💡 The Solution

A clinical engine that **decides**, an LLM that **talks**, and a guardrail layer that keeps them in their lanes — all running on real NHS data so the talking is grounded in what's actually in your area, what the NHS actually offers, and how long things actually take.

### What a user gets back

| # | What you get | How it's powered |
|---|---|---|
| 1 | **Plain-English patient card** — headline + body + next step | Z.ai GLM-5.1 |
| 2 | **9-factor risk picture** — every preventive-care factor labelled `recorded / protective / unknown` | Deterministic rules engine |
| 3 | **NHS Health Check eligibility** — based on the 11-condition NHS exclusion list | Deterministic rules engine |
| 4 | **QRISK3 readiness** — what's missing to compute it (never fabricates a score) | Deterministic rules engine |
| 5 | **Real nearby NHS services** — GP practices, pharmacies, UTCs per postcode | NHS Spine Directory (ODS) — keyless, live |
| 6 | **Local waiting times** — per-ICB monthly RTT % (illustrative, see Limitations below) | Compiled from NHS England RTT statistics (Apr 2026) — cached |
| 7 | **Real population health context** — 5 indicators per local authority | Fingertips (PHE/OHID) — keyless, live |
| 8 | **Verified NHS content links** — specific `nhs.uk` pages matching the patient's situation | Cached, URL-verified |
| 9 | **Honest data-quality badges** — `live / cached / synthetic / missing` on every panel | Per-adapter self-reporting |

---

## 🤖 Z.ai / GLM-5.1 Integration

Z.ai is the **patient-language layer**. Without it the engine outputs are clean but inert. GLM-5.1 is what turns those enums into something a person actually wants to read, click on, and follow up on.

It runs across **five distinct generative surfaces**, each with its own prompt, schema, and safety net:

| Surface | Endpoint | What GLM-5.1 produces |
|---|---|---|
| **GP Card** | `POST /api/nhs/gp-summary` | Headline + body + next-step in the patient's voice |
| **Tone Toggle** | `POST /api/nhs/gp-summary?tone=simple\|detailed` | Same card at year-9 reading age or clinical detail level |
| **Factor Explain** | `POST /api/nhs/factor-explain` | Personalised explanation when user taps a risk chip |
| **Questions to Ask** | `POST /api/nhs/questions-to-ask` | 3–4 tailored questions to bring to the next GP appointment |
| **Unlock Narration** | `POST /api/nhs/unlock-narration` | One sentence narrating when a missing measurement is added |

### Why GLM-5.1 is allowed to be expressive

- The engine projects every patient input into structured enums before GLM-5.1 sees anything. **It never sees raw measurements.**
- Every output is **schema-validated** and **forbidden-token-swept** — `diagnos`, `prescrib`, `%`, `hypertension`, `diabetes`, `heart attack`, `stroke`, etc.
- Urgent-route cards are swept a second time — "preventive", "health check", "pharmacy" must not appear when the patient has a red-flag symptom.
- Every surface has its own **safe-fallback payload** so if Z.ai is down, the user still gets a useful response.
- The test suite (`test/seam.test.ts`) cross-checks that every engine-forbidden claim is catchable by an existing guardrail token. **Build fails if they diverge.**

---

## 🏗️ Architecture

1. **Rules engine decides** — deterministic TypeScript (`src/rules/`, `src/lib/rules/`) picks the route, eligibility and missing measurements. No LLM here.
2. **GLM-5.1 explains** — `src/rendering/` turns the engine's structured output into plain-English cards; it never sees raw measurements.
3. **Guardrails check** — every output is schema-validated and swept for forbidden claims; a deterministic template is used if Z.ai fails or a check trips.
4. **NHS data adapters** — `src/ingestion/` adds postcode, nearby services, population health and waiting-time context.

| Layer | What it does |
|---|---|
| **Contracts** `src/contracts/` | Zod-validated PatientInput + LocalPreventiveContext |
| **Rules Engine** `src/rules/` | Deterministic clinical decisions — no LLM in this path |
| **Ingestion** `src/ingestion/` | Promise.allSettled — one dead source can't sink the rest |
| **Rendering** `src/rendering/` | **Z.ai GLM-5.1 lives here** — 5 renderers + guardrails + fallbacks |
| **HTTP** `src/http/` | Plain `node:http` server (no framework) · CORS · multipart upload via busboy |

### Clinical routing — deterministic, no LLM

| Route | When triggered |
|---|---|
| `urgent_care` | Red-flag symptom — Call 999 / NHS 111. Preventive framing suppressed. |
| `pharmacy_bp_check` | Adult ≥40, no hypertension, BP not checked in 6 months |
| `ask_gp_or_pharmacy_about_measurements` | Any routine measurement missing |
| `gp_review` | All measurements present, no red flags |

### Live data — 4 APIs, zero keys required for `mode=light`

| Source | Key? | What we use |
|---|---|---|
| **postcodes.io** | No | postcode → ICB, lat/lng, ONS codes |
| **NHS Spine Directory (ODS )** | No | Real GP / pharmacy / NHS-trust listings per postcode |
| **Fingertips (PHE/OHID)** | No | 5 public-health indicators per local authority |
| **RTT-by-ICB** | No | Per-ICB monthly % within 18 weeks (24 verified codes) |

---

## 🛡️ Safety Properties (tested, not promised)

- **Never invent a number.** No fabricated CVD risk %, no made-up waiting time.
- **Never personalise area-level data.** Waiting times carry hardcoded `isPersonalPrediction: false`.
- **Never give a diagnosis.** Engine emits `forbidden_claims`; seam test cross-checks guardrail covers every one. Build fails if they diverge.
- **Urgent override beats preventive framing.** Second guardrail sweep on urgent-route cards.
- **Honest data-quality badges.** Every panel shows live vs cached vs synthetic vs missing.

---

## ✅ Live Verification — 16 UK Postcodes (probed 2026-06-06)

| Postcode | Area | Services | Population | Waiting times |
|---|---|---|---|---|
| M13 9PL | Manchester | 21 live | live | 58.4% |
| B1 1BB | Birmingham | 24 live | live | 56.2% |
| LS1 4DT | Leeds | 24 live | live | 60.7% |
| L1 8JQ | Liverpool | 24 live | live | 56.9% |
| BS1 1AD | Bristol | 24 live | live | 62.4% |
| NE1 4ST | Newcastle | 24 live | live | 54.6% |
| SW1A 1AA | Westminster | 3 live | live | 61.2% |
| E1 6AN | City of London | 24 live | live | 57.5% |
| CF10 1EP | Cardiff | 14 live | missing¹ | cached² |
| EH1 1YZ | Edinburgh | 3 live | missing¹ | cached² |

¹ Fingertips is England-only. ² Generic NHS-wide prose, not wrong-area data.

---

## 🚀 How to Run

Requires Node.js 20.16+ or 22.3+. No API keys are needed: without `ZAI_API_KEY` the cards come from the deterministic template fallback.

```bash
# Install
git clone https://github.com/HeinHtet-Phyo/preventpath-healthcare-app.git
cd preventpath-healthcare-app
npm ci

# Dev: API on :3000, UI on :5173 (run in two terminals)
npm run dev:api
npm run dev:ui

# Check the API (light mode uses live NHS data, no key needed)
curl "http://localhost:3000/api/nhs/context?postcode=M13%209PL&mode=light"

# Test and typecheck
npm test
npm run typecheck
```

For live GLM-5.1 cards, copy `.env.example` to `.env` and set a real `ZAI_API_KEY`.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Backend** | TypeScript + `node:http`, run with `tsx` (no web framework) |
| **Validation** | Zod |
| **Testing** | Vitest — 282 tests in 19 files |
| **LLM** | `glm-5.1` via Z.ai API — JSON-mode, temperature 0 |
| **Live data** | postcodes.io · NHS ODS · Fingertips · RTT-by-ICB |
| **AI build workflow** | Z.ai GLM-5.1 via VS Code Continue + Manus AI for UI generation |

---

## ⚠️ Limitations

- **Prototype.** Built in 24 hours at a hackathon; not a regulated medical device and not deployed for real patients.
- **Not medical advice.** It points people to NHS services and questions for their GP; it does not diagnose, prescribe or calculate a risk score.
- **Synthetic login.** The sign-in screen uses hard-coded demo credentials; there is no real authentication and no NHS login.
- **Data freshness.** Waiting-time percentages in `data/rttByIcb.json` are illustrative figures in the range of the April 2026 NHS England release, compiled on 2026-06-06, not live per-ICB statistics. The demo services pack and content links are cached. Postcode, ODS services and Fingertips are fetched live in `light`/`full` mode, so results depend on those services being up. Fingertips covers England only.

---

## 👥 Team

Built at **VibeHack London 2026** in 24 hours by a team of three.

---

## 📄 One-Line Summary

**A clinical engine that decides, an LLM that talks, and a guardrail layer that keeps them in their lanes — all running on real NHS data.**
