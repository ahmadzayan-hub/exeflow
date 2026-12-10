# ExecFlow 0.4.0 local release

Author: Ahmed Zaian. The 0.4.0 notes were added on 10 December 2026; the 0.3.1 text further down is dated 9 November 2026 and still applies.

## What is new in 0.4.0

- **Portfolio home**: a commitments strip (needs my decision, overdue, escalated to me, closure rate, closed on time) reading the same browser-local register as the Commitments screen.
- **Escalation rules** on the Commitments screen: late items are split into remind the owner and needs the director (limit adjustable, default 7 days; an item with no owner goes to the director). A ready reminder can be copied in English or Arabic. Nothing is sent.
- **Interactive portfolio**: quick capture, item actions, timeline, weekly director brief, As of date, insights, light/dark/system themes.
- **Reporting on this device**: CSV, TSV and Excel analysed in the browser with an evidence gate. The token-protected analytics service keeps its offline-by-default policy.
- The Windows package still ships an empty demonstration portfolio. Public web builds show clearly labelled fictional showcase data.
- Optional AI wording exists only as a separate Vercel function that is disabled unless its own key is set on a deployment; it is not part of this package.

Not verified in this release: live local-model inference, a real Vercel deployment and acceptance on a user device.

## 0.3.1 scope (unchanged)

This release supports the complete local labelled-text workflow: capture meeting/source details, parse explicit Arabic/English Action/Decision lines, review exact source quotes and missing fields, save the register, close/reopen items, search and filter, review director follow-up indicators, download a weekly brief, export JSON, and preview/confirm recovery. Corrupt stored text can be downloaded before replacement.

The director view shows outstanding decisions, waiting items, overdue items, closures in the last seven calendar days, closure rate and mean captured-to-closed time. Missing values stay unavailable. Due today is not overdue. Filters do not alter saved records. Closing again after reopening uses the current closure date; this is not immutable history.

## Installation and use

Extract ExecFlowWindowsPackage.zip completely. Install approved Node.js LTS 22+ or put an approved portable node.exe in the Runtime folder. No Node binary is bundled. Double-click StartExecFlow.cmd. It opens http://127.0.0.1:4173/#commitments. Keep the console open. Press Enter to stop. Closing the browser alone does not stop the server. If browser opening fails, copy the printed address manually.

Use the same normal browser profile and fixed origin. Export JSON backups to a separate safe folder after important changes. localStorage is working storage, not a permanent backup. The package never installs dependencies automatically, changes ports, terminates another program, starts a cloud service, or publishes your local records. It binds IPv4 loopback only.

The publicly downloadable package starts with an empty demonstration portfolio. Organisational seed records are replaced during its release build and checked before packaging. Existing source builds retain their current seed and functions. Approved portfolio JSON can be imported locally. Nothing from the operator's browser profile is part of the package or uploaded by the release workflow.

## Validation and maturity

Windows CI tests native command startup, missing Node/build errors, portable Node, occupied port, Enter shutdown and reopening. Persistent Chrome scenarios cover Arabic/English capture, source review, reload, full browser/server restarts, JSON recovery, cancellation, corrupt-text export and invalid backups. The release package is extracted and its native Windows acceptance script runs against the extracted files. Build, frontend and backend suites also run before a main-branch release is published.

Version 0.3.1 is a prerelease with local service-backed voice, Microsoft Graph adapters, reviewed source intake, calendar creation and an automation worker. See [Local Integrations](Local%20Integrations.md) for setup and exact validation boundaries. Whisper/model binaries and an approved Microsoft application ID/tenant are prerequisites, not bundled account access. Automated protocol tests use synthetic providers; live tenant consent, actual mailbox/calendar operations, real email delivery and user-device Arabic speech quality are not certified. Multi-user enterprise storage and immutable approval history remain separate work. Reporting retains its separately configured backend.


Version 0.3.1 bounds local-model CPU/context/output usage, uses bilingual structured extraction, preserves task wording verbatim, accepts an explicit no-commitment result, and rejects paraphrased task text. It adds BackupExecFlow.cmd for checksummed full service snapshots on a different volume, with corruption detection and register-only recovery. A different drive letter does not by itself prove independent physical hardware; select an external device. No background Windows service or persisted Microsoft token is installed. See Local Integrations.md for actual-model acceptance limits.
