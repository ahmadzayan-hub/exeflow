# Keeping local, GitHub and the cloud in step

Three things move, and each has its own path.

| What | Path | Direction |
|---|---|---|
| **The app's code** | GitHub `main` to Vercel (automatic on push); `npm run sync` on a computer | GitHub is the source of truth |
| **Your data** (commitments register, portfolio) | Settings, GitHub sync, to a **private** repository you own | Both ways, with conflict detection |
| **Uploaded files** | Kept in this browser (IndexedDB); not synced | Per device |

## Code

- A push to `main` deploys to Vercel when the project is linked to the repository.
- On a computer, `npm run sync` fetches, fast-forwards, reinstalls dependencies only if the lockfile changed, and rebuilds. It refuses to run over uncommitted changes and never merges, rebases or discards anything. If local and GitHub have both moved it stops and says so.

## Data

Create an empty **private** repository (for example `your-name/exeflow-data`), and a fine-grained personal access token limited to that repository with **Contents: read and write**. In Settings, GitHub sync, enter `owner/name`, the token, then **Sync now**.

- Files written: `exeflow-data/commitments.json` and, when the portfolio on screen is your own data and not the fictional showcase, `exeflow-data/portfolio.json`.
- **A public repository is refused** before anything is read or written.
- Each sync compares three things: the local file, the remote file, and what was last synced. Only one side changed: it is carried across. Neither: nothing happens. **Both changed, or the first sync finds different copies: nothing is overwritten.** You choose *Keep this device's copy* or *Take GitHub's copy*.
- A remote file that is not a valid ExecFlow file is left alone and reported.
- The token lives in memory and is lost on reload unless you tick *Remember the token on this device*; then it sits in this browser's storage, readable by anyone using the browser.
- Sync is manual. Run it on each device when you start and when you finish.

## Uploaded files

Spreadsheets you analyse are parsed in a background worker and kept in this browser so they survive a reload (newest 12, removable). They are not synced and are never uploaded.

## Content security

The deployed app's policy allows connections to itself and to `https://api.github.com` only. AI calls go through `/api/ai` on the same origin; provider hosts are never contacted from the browser.
