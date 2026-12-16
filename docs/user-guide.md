# User guide

ExecFlow answers five questions for a director: what did we decide, who owns it, when is it due, what slipped, and what needs me now. This guide walks through each screen. Every screen works in English and Arabic. Use the language button in the header; the layout flips to right to left.

## The screens

| Screen | Use it to |
|---|---|
| **Portfolio** | See decisions, overdue items and what you are waiting for, then drill into any project or contract. |
| **Timeline** | See start, completion, progress and milestones of every project on one calendar, with today marked. |
| **Weekly brief** | Produce the one-page weekly review and share it as text, Markdown or PDF. |
| **Commitments** | Keep the register of decisions and actions from minutes, with closure tracking, escalation and a weekly brief. |
| **Reporting** | Turn a spreadsheet into key figures, charts, verified findings and a management report. |

Press **C** anywhere to open Quick capture. Press **Esc** to close any dialog.

## Portfolio

The four tiles at the top are the director's questions: *Needs my decision*, *Waiting for others*, *Overdue*, *Closed this period*. Click a tile to filter the project grid to the projects behind that number.

Below the tiles:

- **Schedule health by asset** shows how many projects are on track, at risk, delayed or not assessed, split by Dubai Metro, Dubai Tram and shared assets.
- **Known value by category** shows where the money sits. Projects without a value on file are counted in the tile, never guessed.
- **Director attention** lists the actual items in three columns. Each row has **Done** and **+7d** buttons. Done closes the item today. +7d moves the due date by a week; an item that is already late restarts from today.
- **Project cards** show value, dates, time elapsed, planned versus actual progress, the next milestone and where the data came from.

Click a project to open its drawer. The **Monthly update** block at the top lets you enter planned and actual progress and change the stage. The variance recalculates as you type. Milestones can be marked done or reopened. Items can be closed, snoozed or reopened.

### How health is decided

Health is computed, never typed in:

| Case | Result |
|---|---|
| Planned and actual progress on file, actual minus planned is -2 points or better | On track |
| Between -2 and -10 points | At risk |
| Worse than -10 points | Delayed |
| No progress data, milestone more than 60 days late | Delayed |
| No progress data, a milestone late by up to 60 days or marked at risk | At risk |
| Nothing to assess | Not assessed |

Some flags come from dates alone. A milestone past its planned date is overdue. A contract ending within 90 days appears under *Needs my decision* as a renewal or retender decision. A project nearing completion appears in its drawer only.

### The As of date

The **As of** control next to the tabs recalculates everything for another date. **Today** jumps to the current date. This is how you prepare for a meeting next week ("what will be overdue by then?") or reproduce last week's brief.

## Quick capture

Open it with the **Quick capture** button or the **C** key. Type or dictate what was decided or promised:

> سجّل إن علي لازم يراجع عرض المقاول قبل الخميس، وعايز رد من المالية على الدفعة السابعة.

> Ask Omar to send the revised programme by Sunday, and I need a reply from Finance on payment 7 tomorrow.

ExecFlow splits the text into commitments and proposes, for each: a title, a type (decision, waiting, note), an owner, a due date and, when the wording is clear enough, a project. Nothing is saved until you confirm. Edit any field, untick what you do not want, and choose **Save to register**. Items without a project go to the **Director inbox**.

Date wording understood: today, tomorrow, weekdays, *next week*, *end of the month*, *in N days or weeks*, ISO dates, day/month dates, and the Arabic equivalents. "Before Thursday" is read as the day before, and the dialog says so, so you can correct it.

**Dictation** uses your browser's speech service. In Chrome and Edge the audio is processed by the browser vendor, not by ExecFlow. If your browser does not support it, the button is hidden and typing works the same way.

### Commitments strip

Under the tiles, a strip shows the commitments register at a glance: *needs my decision*, *overdue*, *escalated to me*, *closure rate* and *closed on time*. It reads the same register as the Commitments screen, in this browser only. When the register is empty it invites you to paste the first minutes; when the stored register cannot be read it says so instead of showing zeros.

![Commitments strip](assets/screens/commitments-strip-en.png)

- **Closure rate**: closed items divided by all recorded items.
- **Closed on time**: among closed items that had a due date, the share closed on or before it. Items without a due date are not counted either way.
- **Escalated to me**: open or waiting items that are late by the escalation limit or more, or late with no owner.

## Timeline

Each bar runs from start to completion. The filled part is actual progress and the black tick is where the plan says it should be. Diamonds are milestones: solid when done, red outline when late. A dotted tail is the defects liability period. Projects with no start or completion date are listed under the chart so nothing disappears. Click a bar to open the project.

## Weekly brief

The brief is built from the register: decisions, overdue items, waiting items, what closed in the period, projects behind plan and the gaps in the data. Choose English or Arabic independently of the interface. Then:

- **Copy as text** gives plain text that pastes cleanly into WhatsApp or email.
- **Download .md** gives Markdown.
- **Print or save as PDF** uses the browser's print dialog; the page is laid out for A4.

## Commitments and escalation

The Commitments screen turns labelled minutes (`Action: ... | Owner: ... | Due: ...`) into a register you review before saving. Below the director follow-up numbers, the **Escalation** section applies one rule:

| Days past due | What happens |
|---|---|
| 1 up to the limit | The owner is reminded. **Copy reminder** puts a ready sentence on the clipboard, in English or Arabic. |
| The limit or more (default 7, you can change it) | The item goes to the director's list. |
| Any lateness with no owner | The director's list, because there is nobody to remind. |

Nothing is sent from the screen. The list says who to chase and who must decide, from the due dates in the register. Changing the limit affects the view only and is not saved.

![Escalation](assets/screens/escalation-en.png)

## Reporting

Drop in a CSV, TSV or Excel file. In the default **Browser** mode the file never leaves your device: ExecFlow reads it, profiles it, computes aggregates, trends, distributions and outliers, and writes findings in which every number can be traced to a computation. A reviewer step rejects any statement whose numbers are not in the evidence. See [Analytics](analytics-os.md) for the optional AI narrative, PDF and Word support, and the agent pipeline.

## Settings, AI and sync

**Settings** shows which AI models are ready, lets you test each one, and chooses how answers are produced: *Automatic* (a council for reports when two or more models are ready), *One model with failover*, or *Council*. If no model is ready it lists the variables to set. See [AI router](ai-router.md).

**Ask ExecFlow** on the Portfolio answers questions such as "what is overdue and who should I chase". Only counts are sent unless you tick *Let the assistant see item titles and owners*. If an answer states a number that is not in your data it is discarded and nothing is shown. Under each answer, *how this was decided* lists every model that was asked.

**GitHub sync** keeps the register and portfolio in step across your devices through a private repository. See [Sync](sync.md).

**Several files at once.** Drop or choose multiple spreadsheets on Reporting. They are read in the background, kept under *Your files* so they survive a reload, and you can cancel a long read.

**On a phone** the tabs move to a bar at the bottom. Install the app from Settings (or your browser's menu) and it opens offline.

## Where your data lives

Edits are saved in your browser on this device. They are not uploaded anywhere. To keep a copy or move to another device, use **Data, then Export JSON**, and **Import JSON** on the other device. **Discard my edits** returns to the base data. See [Data governance](data-governance.md).

## Keyboard

| Key | Action |
|---|---|
| C | Quick capture |
| Esc | Close the open dialog or drawer |
| Tab | Move through controls; all actions are reachable by keyboard |
