# AI router and orchestrator

ExecFlow can write and answer with **Claude, ChatGPT, Copilot, Groq, OpenRouter and a local Ollama model**. A router picks the model for each task, moves to the next one when a model fails, and, for reports, can ask several models and let an **orchestrator** decide. Code does the checking; models never get the last word on a number.

![Settings](assets/screens/settings-ai.png)

## How a request flows

```mermaid
flowchart LR
  UI[Browser: facts and a task name] --> H[/api/ai handler/]
  H -->|access key, rate limit, size limit| R[Router]
  R -->|best available first| P1[Provider 1]
  R --> P2[Provider 2]
  R --> P3[Provider 3]
  P1 & P2 & P3 --> V[Checks: numbers in the facts, required structure]
  V -->|two or more pass| J[Judge: independent model call]
  J -->|invalid or down| S[Rules score]
  V -->|one passes| O[Answer]
  J --> O
  S --> O
  O -->|text + who answered and why| UI
```

1. **The browser sends facts and a task name**, never a prompt. The server builds every prompt, so the endpoint cannot be used as an open proxy to a paid model.
2. **The router** orders the providers that are configured, allowed and not paused, by the task's preference.
3. **Single mode**: try the first; on an error or a rejected answer, try the next.
4. **Council mode** (default for reports when two or more are ready): up to three providers answer in parallel.
5. **Hard checks run on every answer first.** A report may not state a number that is not in the findings, KPIs or dataset, and must have the required headings. A failing answer is rejected whatever any judge would say.
6. **The judge** (the best available model, shown the surviving answers unlabelled and in shuffled order) picks one. Its reply must name a valid label. If it errors or answers badly, a **rules score** decides: structure 50%, agreement with the other answers on the numbers 30%, length near the median 20%.
7. **The chosen text is always one candidate's text, never a blend**, so the numeric check that already ran still holds for it. The browser checks again on arrival.
8. Every answer comes back with its **provenance**: council or single, who answered, who judged, what failed, and how long each took.

## Providers

| Provider | Variable | Default model | Notes |
|---|---|---|---|
| Claude | `ANTHROPIC_API_KEY` | `claude-sonnet-5-5` | Anthropic Messages API |
| ChatGPT | `OPENAI_API_KEY` | `gpt-4.1` | Default model is a starting point; set `OPENAI_MODEL` |
| Copilot | `GITHUB_MODELS_TOKEN` | `openai/gpt-4.1` | **GitHub Models**, not the Copilot chat product. Microsoft 365 Copilot and GitHub Copilot expose no general inference API |
| Groq | `GROQ_API_KEY` | `openai/gpt-oss-120b` | Open-weight models |
| OpenRouter | `OPENROUTER_API_KEY` | `openrouter/auto` | One key, many models |
| Ollama | `OLLAMA_MODEL` | none | Local, no key; only reachable when the server runs on the same machine |

Every provider also takes `<NAME>_MODEL` and `<NAME>_BASE_URL` overrides. All variables are listed in `.env.example`.

## Task preferences

| Task | Preference, first tried first |
|---|---|
| `report` | Claude, ChatGPT, Copilot, OpenRouter, Groq, Ollama |
| `chat` | ChatGPT, Claude, Groq, Copilot, OpenRouter, Ollama |
| `test` | Claude, ChatGPT, Copilot, Groq, OpenRouter, Ollama |

These are defaults, not benchmark results. Change them with `EXECFLOW_AI_ROUTES`, for example `{"report":["openai","anthropic"]}`.

## Failure handling

- **Circuit breaker.** A bad key (401 or 403) pauses a provider for ten minutes, a rate limit for one minute, and three consecutive server, network or timeout failures for thirty seconds. State is per server instance; on serverless it avoids hammering a broken provider but is not a guarantee.
- **Corrective retry.** If a model rejects `temperature` or one of the token-limit fields, the call is retried once with the other form.
- **Nothing passes the checks.** The endpoint answers `422` with every candidate's reason. The screen keeps the verified, rules-based report.
- **Nothing answers.** `502`. The screen keeps the verified report.

## Controls

| Variable | Effect |
|---|---|
| `EXECFLOW_ACCESS_KEY` | Callers must send it in `x-execflow-key`. Without it the status call reveals nothing but `enabled` and `requiresKey` |
| `EXECFLOW_AI_PROVIDERS` | Allow-list, for example `anthropic,openai` |
| `EXECFLOW_AI_ROUTES` | Per-task preference override |
| `EXECFLOW_AI_COUNCIL_MAX` | Models in a council, 2 to 4 (default 3) |
| `EXECFLOW_AI_TIMEOUT_MS` | Per provider, default 20000 |
| `EXECFLOW_AI_RATE` | Requests per address per ten minutes, default 12 |
| `EXECFLOW_AI_DISABLE=1` | Switch the endpoint off |

## What leaves the device

Findings, KPI values and counts you chose to analyse, and the question you typed. **Never file rows.** In the assistant, item titles and owners are sent only if you turn that on in Settings (off by default). Keys are read on the server only and are never returned or logged; logs carry task, provider, status and milliseconds, not content.

## Where it runs

| Where | How |
|---|---|
| Cloud and phone | Vercel function `api/ai.mjs` (a generated bundle of `src/ai`). Set the variables in the project settings |
| This computer | `npm run dev` or `npm run preview`; put the variables in `.env.local` (git-ignored). The same handler serves `/api/ai` |
| Windows local package | Stays offline. It does not serve `/api/ai` |

`api/ai.mjs` is generated: run `npm run build:api` after changing `src/ai`. CI fails if it is stale (`npm run check:api`).

## What has and has not been verified

Verified: 63 unit tests with faked providers (routing, failover, circuit breaker, council, judge fallbacks, guard rejection, secrets never returned) and an end-to-end run over HTTP against three local fake servers speaking each provider's request shape.

**Not verified: any live call to Anthropic, OpenAI, GitHub Models, Groq or OpenRouter.** The build environment has no route to them. Use Settings, Test, on each provider after you add a key. Default model names for ChatGPT and Copilot are the most likely to need updating.
