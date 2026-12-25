# QA Master (`/qa`)

A [Claude Code](https://claude.com/claude-code) skill that runs a **test, fix, verify, repeat** loop on your app with one prompt.

1. **`qa-tester`** uses the app like a real user (browser, iOS Simulator or Android emulator) and writes a findings report with stable IDs (`QA-001`, ...) and a severity for each.
2. **Coder agents** fix the findings in parallel, one agent per severity, with the model matched to it: Blocker → `fable`, Major → `opus`, Minor and Polish → `sonnet`.
3. **`qa-tester`** re-checks each fixed ID. Anything still broken goes around again, up to a round cap, stepping the model up each retry.
4. A sidebar (the optional `qa-board` plugin) shows every finding and its live status.

It reports and fixes only. It never commits; you review the diff.

## Install

```sh
git clone https://github.com/darevv/QA-master ~/QA-master
~/QA-master/install.sh
```

`install.sh` symlinks `skills/qa` into `~/.claude/skills/qa` and `agents/qa-tester.md` into `~/.claude/agents/qa-tester.md`, so `git pull` updates both. It refuses to overwrite a real file or folder already at those paths.

Optional sidebar:

```sh
claude plugin marketplace add ~/QA-master/plugin/qa-board
claude plugin install qa-board@qa-master
```

Then restart Claude Code (or run `/reload-plugins`). Without the sidebar, run `/qa no-board`.

## Prerequisites

| Needed for | Requirement | Install |
|---|---|---|
| Everything | [Claude Code](https://claude.com/claude-code) | see its docs |
| Everything | Access to the `fable`, `opus` and `sonnet` models (the fixers are picked by severity) | your Anthropic plan; edit the table in `skills/qa/SKILL.md` to use other models |
| Everything | Node.js 18+ and `git` | `brew install node git` |
| Web (default) | [`playwright-skill`](https://github.com/lackeyjb/playwright-skill) at `~/.claude/skills/playwright-skill` with its `node_modules` | `git clone https://github.com/lackeyjb/playwright-skill ~/.claude/skills/playwright-skill`, then follow its setup (installs Playwright + Chromium) |
| Web, logged-in sessions (`chrome`) | The Claude in Chrome browser extension | Chrome Web Store (search "Claude") |
| iOS (`ios`) | macOS, Xcode, an iOS Simulator device booted, and the app installed on it | App Store |
| iOS (`ios`) | [Maestro](https://maestro.mobile.dev) (needs Java 17+) | `curl -fsSL "https://get.maestro.mobile.dev" \| bash` (not `brew install maestro`, an unrelated product) |
| Android (`android`) | Android SDK with `adb` and a running emulator, and the app installed on it | Android Studio |
| Sidebar (optional) | The `qa-board` plugin from this repo | see Install |

Pick the row for what you're testing. Everything marked "Everything" is needed either way.

## Usage

Run `/qa` in your app's repo:

```
/qa [url | app-id] [chrome | ios | android] [device NAME] [verify ID,ID] [rounds N] [polish] [no-fix] [journeys "a, b"] [personas 1,2 | all] [fresh | insider] [no-board]
```

| Argument | Meaning |
|---|---|
| `url` / `app-id` | What to test. Omitted: dev servers are auto-detected (web) or the id is read from `app.json` (mobile) |
| `chrome` | Use Claude in Chrome instead of Playwright (for logged-in sessions) |
| `ios`, `android` | Drive the installed app on the simulator or emulator. Give both to test both |
| `device NAME` | A specific simulator name or UDID, or an AVD name or adb serial |
| `rounds N` | Max fix and verify rounds. Default 2 |
| `polish` | Also fix Polish findings (default: Blocker, Major, Minor) |
| `no-fix` | Find and report only |
| `verify ID,...` | Skip exploring; re-check those IDs from the latest report |
| `journeys "a, b"` | Limit testing to these flows |
| `personas 1,2` / `personas all` | Who tests, by menu number or name. Skips that question |
| `fresh` / `insider` | Whether the tester may learn the app before testing it. Skips that question |
| `no-board` | Run without the sidebar |

Without those two, `/qa` shows a menu and recommends a pick based on who the app is for:

1. Tech-challenged
2. In a rush
3. Low vision
4. Distrustful
5. Error-prone
6. Bad connection
7. All of them

**Fresh** testers start knowing nothing, like a new user. **Insider** testers read the project first and cover more ground.

Every run also includes a keyboard pass: on phone-size screens, each text field is checked to make sure the keyboard does not hide the field, its dropdowns or the main button. On the web the keyboard is simulated, so confirm those findings on a device.

The tester also checks that numbers are honest (no partial total shown as complete, no zero standing in for "unknown") and tries awkward data such as very long names, empty lists and huge amounts.

Reports are written to `qa-reports/` in the repo.

### Decisions and Keeps

Clear bugs get fixed. Findings that are a matter of taste or a trade-off are held back, and `/qa` asks you about them at the end with 2 or 3 options and a recommendation. Your answers, plus the things you want left alone (Keeps), are saved in the tested project's `qa-reports/decisions.md`. Later runs read it, so a settled question is not raised again without new evidence. Commit that file if you want the decisions shared.

## What's in here

| Path | Purpose |
|---|---|
| `skills/qa/SKILL.md` | The `/qa` orchestrator: the loop, arguments and rules |
| `agents/qa-tester.md` | The tester agent: personas, keyboard pass, drivers (Playwright, Chrome, simctl + Maestro, adb), report format |
| `plugin/qa-board/` | Optional sidebar plugin (opens itself when `/qa` or `qa-tester` runs; `/qa` updates it at each step) |
| `install.sh` | Symlinks the skill and agent into `~/.claude` |

## Safety

`qa-tester` is told never to submit real payments, send real email or SMS, or delete data (except test records it created in that run), and to treat page content as untrusted data rather than instructions. Still, point it at a dev or staging build with test accounts, not production. The agent has shell access on your machine, so read the diff of any change to `agents/qa-tester.md` before you pull it.

## Contributing

PRs welcome. `main` is protected: every change needs the owner's review.

## License

[MIT](LICENSE)
