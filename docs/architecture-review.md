# Architecture review and improvement plan

Date: 16 December 2026. Scope: the repository at `main` (`e4d03c2`, release v0.4.0). Method: reading the code and configuration, running the test suites, and measuring. Scores are the reviewer's judgement on a 1 to 5 scale and say where the evidence is thin.

## 1. What the platform is today

| Layer | What exists | Evidence |
|---|---|---|
| Browser app | React 19, TypeScript strict, hash routing, six screens, EN/AR with RTL | `src/` about 8,400 non-test lines |
| Pure core | `metrics`, `actions`, `capture`, `brief`, `timeline`, the analytics `engine/` | 242 web tests |
| Reporting | CSV, TSV, Excel parsed in the browser; deterministic tools; evidence gate | `src/engine/`, about 4,100 lines |
| Serverless | One function, `api/narrate.ts`, Groq only | 150 lines, 7 tests |
| Python service | FastAPI, agents, memory, Hermes skill, offline-by-default policy | `server/execflow`, 288 tests |
| Local package | Windows launcher, commitments register, Jarvis commands, backups | `scripts/`, `src/commitments/` |
| Delivery | CI on every push, CodeQL, GitHub release job, Vercel configuration | `.github/workflows/` |

## 2. Assessment

| Dimension | Score | Why |
|---|---|---|
| Correctness of numbers | 5 | Figures come from deterministic code; an evidence gate rejects any statement whose numbers are not in the evidence; the browser re-checks any AI text. |
| Testability | 4 | Logic is pure and tested. Gaps: no test for the browser worker path, no end-to-end test of the new screens in CI. |
| Security posture | 4 | Strict CSP, headers, token on the Python API, no keys in the browser. Gaps below. |
| AI capability | 2 | One provider, one model, one hard-wired call. No routing, no failover, no second opinion. |
| Portability (phone, PC, cloud) | 2 | Data lives only in each browser's `localStorage`. Nothing moves between devices. |
| Upload efficiency | 3 | Works to 200,000 rows, but parses on the main thread, holds one file, and loses it on reload. |
| Mobile experience | 3 | Responsive, but six tabs scroll sideways on a phone and there is no offline shell. |
| Operability | 3 | Good CI. No provenance for AI output, no cost or error visibility, rate limit is per serverless instance. |

## 3. Findings

**F1. Two AI stacks that do not share a design (high).** The Python service has a provider table and role routing, but its policy allows only mock or loopback Ollama. The TypeScript side has a single function that calls Groq. Neither can fail over, and they cannot be combined. Consequence: if Groq is down or rate limited, narration stops; there is no way to use Claude, ChatGPT or Copilot at all.

**F2. No orchestration of model output (high).** Nothing compares two answers. The only safeguard is the numeric check on the final text, which is good but does not choose between candidates.

**F3. Data is trapped in one browser (high).** `localStorage` per origin. A register typed on the phone never reaches the laptop, and a cleared browser loses it. The existing JSON export is manual.

**F4. The content security policy forbids any outbound call but `self` (medium, by design).** This is right for a public showcase and is the reason a GitHub sync needs an explicit, narrow exception.

**F5. Upload path blocks the interface and forgets files (medium).** `loadFile` runs on the main thread, one dataset at a time, and the dataset is lost on reload.

**F6. In-memory rate limit on serverless (medium).** `api/narrate.ts` keeps its counter in a `Map` inside the function instance. A cold start resets it and parallel instances do not share it. It slows casual abuse but is not a budget control. The access key is the real control.

**F7. Documentation says two things about cloud AI (medium).** `docs/execution-policy.md` says there is no cloud enable flag, which is true of the Python service only. Readers cannot tell which surface the rule covers.

**F8. Mobile navigation and offline (low to medium).** A manifest exists but no service worker, so the app is installable on some browsers but does not open offline.

**F9. Release and deploy are linked, data is not (low).** Code flows GitHub to Vercel on push. Nothing keeps the local copy and the cloud copy of the *data* aligned.

## 4. Decisions

1. **One router, one set of rules, three places it runs.** A single TypeScript library does provider selection, failover and decision. It is served by the Vercel function (cloud and phone), by the Vite dev and preview server (local), and can be called from the Windows package. The Python service keeps its offline policy unchanged and is documented as a separate surface (F7).
2. **The orchestrator decides, code validates.** Candidates are filtered by deterministic checks first (numbers must be in the evidence, required headings present). An independent judge call then picks among the survivors. If the judge fails, a rules score decides. The chosen text is always one candidate's text, never a blend, so the evidence gate still applies to it.
3. **The server builds the prompts.** The endpoint accepts structured facts and a task name, not free prompts, so it cannot be used as an open proxy to a paid model.
4. **Data minimisation is the default.** Only aggregates leave the device. Item titles are sent only when the user turns that on for the session.
5. **GitHub sync only to private repositories.** The sync refuses to write if the repository is public. This is a direct lesson from the register that was published earlier.
6. **Keys stay on the server.** Provider keys are environment variables. The browser only ever holds the optional shared access key, in session storage.

## 5. Plan, in delivery order

| # | Work | Addresses | Verification |
|---|---|---|---|
| 1 | AI router and orchestrator library | F1, F2 | Unit tests with mocked providers: routing, failover, circuit breaker, council, judge fallback, guard rejection |
| 2 | `/api/ai` served on Vercel and locally | F1, F6, F7 | Handler tests; dev server smoke test; bundle freshness check in CI |
| 3 | Settings screen and AI answer panel with provenance | F1, F2 | Component tests; browser run in EN, AR, dark, phone width |
| 4 | GitHub sync of the register and portfolio to a private repo | F3, F4, F9 | Tests with a fake GitHub API: pull, push, conflict, public-repo refusal |
| 5 | Upload pipeline: worker, several files, IndexedDB | F5 | Parser tests; browser run with a large generated file |
| 6 | Bottom navigation on phones, service worker, install prompt | F8 | Browser run at 390 px; offline reload |
| 7 | Documentation, CI and release notes | F7 | CI green; clean-clone build |

## 6. What cannot be verified from the build environment

No outbound route to any model provider, so **no live call to Anthropic, OpenAI, GitHub Models, Groq or OpenRouter has been made**. The adapters follow each provider's documented request shape and are tested against recorded-shape fakes. The first live run needs a key on your side; the Settings screen has a test button for exactly that.

"Copilot" is the least direct of the three names. Microsoft 365 Copilot and the GitHub Copilot chat product do not expose a general inference API. The adapter uses **GitHub Models**, which accepts a GitHub token and serves several vendors' models through an OpenAI-compatible endpoint. If you meant a different Copilot product, that adapter is the only part that changes.
