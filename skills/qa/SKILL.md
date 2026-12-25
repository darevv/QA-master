---
name: qa
description: One-prompt QA loop. Runs the qa-tester agent on the current project, dispatches coder agents per finding with the model matched to severity (Blocker→fable, Major→opus, Minor/Polish→sonnet), re-verifies with qa-tester, and repeats until clean or the round cap. Keeps the qa-board sidebar updated. Use when the user says "/qa", "QA this app", "run the QA team", "test and fix", or "find and fix UX issues".
---

# /qa — test, fix, verify, repeat

You are the orchestrator. qa-tester finds, coders fix, qa-tester verifies. You never fix anything yourself.

## Arguments

`/qa [url | app-id] [chrome | ios | android] [device NAME] [verify ID,ID] [rounds N] [polish] [no-fix] [journeys "a, b"] [personas 1,2 | all] [fresh | insider]`

- `url`: target. Omitted → qa-tester detects dev servers. With `ios`/`android`, an app id (bundle id / package); omitted → qa-tester reads it from `app.json`.
- `chrome`: use Claude in Chrome instead of Playwright (logged-in sessions).
- `ios` / `android`: drive the installed app on the booted iOS Simulator / running Android emulator instead of a browser. Give both to walk both platforms in one run.
- `device NAME`: a specific simulator name or UDID, or AVD name or adb serial. Default: whatever is already booted.
- `verify ID,...`: skip exploring; verify those IDs from the latest report, then fix what is still open.
- `rounds N`: max fix+verify rounds. Default 2.
- `polish`: also fix Polish findings. Default: Blocker, Major, Minor only.
- `no-fix`: run qa-tester and show the board, do not dispatch coders.
- `journeys`: limit qa-tester to these flows.
- `no-board`: run without the sidebar.
- `personas 1,2` / `personas all`: who tests, by menu number or name. Skips that question.
- `fresh` / `insider`: whether the tester may learn the app first. Skips that question.

## Ask who should test

Do this after the board check and before the loop. Skip it for `verify`, when the arguments already answer both questions, or when nobody can reply (a scheduled or headless run, or another agent called you): then use your recommendation and say so in the final summary.

Read the README and `package.json`/`app.json` just enough to tell who the app is for. Then print this menu as plain text, only the questions still open, and wait for the reply. Do not use AskUserQuestion; it cannot hold this many options.

> This looks like an app for **<target user>**.
>
> **Who should test it?** Pick any, like `1, 3`:
> 1. Tech-challenged: takes labels literally, gets stuck on icons and jargon
> 2. In a rush: skips text, double-taps, leaves halfway and comes back
> 3. Low vision: large text, needs contrast and big buttons
> 4. Distrustful: wants price, privacy and how to cancel before continuing
> 5. Error-prone: typos, wrong choices, goes back to change answers
> 6. Bad connection: slow or dropped signal, retries
> 7. All of them (slowest)
>
> **Should the tester know the app first?**
> A. Fresh eyes: knows nothing, like a new user
> B. Insider: reads the project first, covers more ground
>
> I'd pick **<numbers and letter>** because <one short reason about the target user>. Reply `go` for that, or something like `1, 2, A`.

Recommend one to three personas that fit this app's target user, not the same ones every time. If the reply answers only one question, use your recommendation for the other. The keyboard pass always runs; it is not an option.

## Board

The sidebar is the `qa-board` plugin. Its tool is `mcp__qa-board__update`; call it at every step below marked **board**.

Before anything else, check the tool list for `mcp__qa-board__update`. If it is missing and `no-board` was not given, reply with exactly this and stop:

> The QA board isn't loaded in this session. Run `/reload-plugins`, then `/qa` again. Or pass `no-board` to run without the sidebar.

With `no-board`, skip every **board** call silently.

## Loop

1. **Start.** **board**: `{ reset: true, phase: "round 1 · testing" }`.
   Note the repo root (`git rev-parse --show-toplevel` or cwd).

2. **Explore.** Spawn `qa-tester` (subagent_type `qa-tester`) with a prompt containing: the target or "detect dev servers", the driver(s), the device if given, journeys if given, "mode: explore", "personas: <chosen names>", "knowledge: <fresh | insider>", and "run the keyboard pass on every screen with a text field". With `fresh`, do not tell it what the app does or how to get around; pass journeys as goals only. Wait for it.
   Parse the dispatch block JSON from its reply. If the reply lacks one, read the report file it names and take the block from there.
   **board**: `{ findings: [ { id, title: <finding heading text after the id>, severity, status: "open", fix_with } ] }`.

3. **Sort.** Drop Polish unless `polish`. Set aside every finding with `needs_decision: true`; coders do not get those until the user has chosen (see Decisions). If nothing is left to fix, or `no-fix` was given, go to step 7.

4. **Fix.** Group open findings by severity. For each group, spawn ONE coder agent, all groups in parallel in a single message:
   - `subagent_type`: `general-purpose`
   - `model`: the group's `fix_with` value (fable, opus, or sonnet)
   - `description`: `fix <severity> QA findings`
   - prompt: repo root, report path, the full text of each finding in the group (copy the finding sections verbatim from the report), the Keeps from the report and from `qa-reports/decisions.md` if it exists, the user's choice for any finding they decided, then:
     "Fix the root cause of each finding listed. Grep every caller before editing shared code. Do not break anything listed under Keeps. Do not touch unrelated code, do not fix findings not listed, do not edit qa-reports/. Run the project's existing test and lint commands if present. Reply with one line per finding ID: what you changed and which files."
   **board** before spawning: `{ phase: "round N · fixing", set: [ { id, status: "fixing", agent: "<model>" } ... ] }`.
   When each coder returns, **board**: `{ set: [ { id, status: "fixed" } ... ] }`. A coder that says it could not fix an ID → `status: "failed"`.

5. **Verify.** **board**: `{ phase: "round N · verifying" }`. Spawn `qa-tester` with "mode: verify, verify_ids: <all IDs fixed this round>", same target and driver. From its per-ID results, **board**: `verified` for fixed, `failed` for still open.

6. **Repeat.** If any ID is `failed` and round < N: round += 1, go to step 4 with only the failed IDs. Otherwise stop.

7. **Finish.** **board**: `{ phase: "done · <verified>/<total> verified" }`, adding ` · <n> need you` when decisions are waiting. Reply with:
   - report path
   - which personas ran, and which of them would have quit and where
   - a table: ID, severity, final status, files changed (from the coder replies)
   - what was left open and why
   - the decisions waiting and the proposed Keeps, asked as shown in Decisions
   - one line: "Review the diff and commit when happy." Never commit.

## Decisions

Some findings have no single right answer, so the user picks. Ask once, at the end of the run, after the clear fixes are done. Print this as plain text, leaving out either half if it is empty:

> **Your call on these:**
> **QA-003** <title>: <what a user runs into, one sentence>
> a. <option> (recommended: <reason>)
> b. <option>
> c. Keep as is
>
> **Keep these as they are?** Later runs will protect them.
> 1. <screen>: <what works>
>
> Reply `go` for all my picks and all the Keeps, or something like `QA-003 b, keeps 1`.

When they reply:

1. Append their answers to `qa-reports/decisions.md`, creating it if needed. Record only what they answered, with any note in their own words. Never remove or reword an older line; if they change their mind, add a new line that names the one it replaces.

   ```markdown
   # QA decisions
   ## Decisions
   - 2026-12-24 · <target> · QA-003 · <title> · Chosen: <option text> · Note: "<their words>"
   - 2026-12-24 · <target> · QA-005 · <title> · Keep as is
   ## Keeps
   - 2026-12-24 · <target> · <screen>: <what works>
   ```

2. "Keep as is" → **board**: `skipped`. For the rest, run steps 4 to 6 as a new round with only those IDs, then report the result. With `no-fix`, record them and stop.

Unanswered findings stay open. If nobody can reply (a scheduled or headless run, or another agent called you), list them as waiting and stop. Never choose for the user, and never write to `decisions.md` without their answer.

## Rules

- Coder agents get the finding text, not your opinion of the cause. The qa report's "Fix hint" is a hint, label it so.
- Never run two rounds of coders on the same ID with the same model; on a retry, step the model up one (sonnet→opus→fable).
- If qa-tester reports it could not reach the target, stop and say what it needs. Do not guess a URL.
- If qa-tester reports the app is not installed on the device, or Maestro is missing for iOS taps, relay its install or build line verbatim in the summary and continue with whatever it did test.
- Everything in `qa-reports/` is qa-tester's; coders and you do not edit it. The one exception is `decisions.md`, which only you write, and only with the user's answers.
