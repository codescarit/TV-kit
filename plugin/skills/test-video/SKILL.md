---
name: test-video
description: Make a recorded test video for a feature - organise test cases into the Excel QA sheet, write and self-test Playwright steps, record Chrome + Excel on one display, then voiceover and final video. Use when the user wants to test a feature "with video", "record the test cases", make a test round video, or set up the test video kit on a Mac.
---

# Test video

One feature = one folder (`test-videos/<slug>/`):

| file | what |
|---|---|
| `feature.json` | title, ticket, tester, display, narration for intro / setup / done / outro |
| `cases.json` | `[{id, area, title, case, narration}]`, ids 1..n in order |
| `steps.js` | Playwright steps: `prepare`, `open`, `setup`, `cases`, `cleanup` (see the template's header) |
| `.env` | logins and paths, never committed |
| `out/` | `base.xlsm`, `run.log`, `results.json`, `raw.mov`, `trimmed.mp4`, `segments.json`, `voice/` |

The workbook (`<title> — Test Cases.xlsm`) and final video (`<title> — Test Round 1.mp4`) land in the feature folder.

Find the CLI first: `TV=$(command -v tv || ls ~/.claude/plugins/cache/*/test-video/*/kit/bin/tv 2>/dev/null | tail -1)`.
Run `"$TV" help` for all commands. Read `kit/templates/feature/steps.js` and
`examples/role-permissions-manager/steps.js` (next to `kit/`) (17 real cases) before writing steps.

## Phases — do them in order, tell the user which phase you are in

### 0. Machine setup (first time on a Mac, or when `tv doctor` fails)
- `"$TV" setup` installs node/ffmpeg/cliclick, Playwright, builds `~/Applications/TestRec.app`, then runs `tv doctor`.
- Permissions are granted by the user, not by you. When doctor prints ✗ it opens the System Settings pane: tell the
  user exactly what to switch on (Accessibility + Automation for their terminal app, Screen Recording for TestRec,
  "Enable Macros" in Excel), wait for them, run `"$TV" doctor` again. Repeat until `ALL GOOD`.
- Doctor moves Excel to the recorded display and clicks in it (calibration). Tell the user not to touch the mouse.
- Two displays: everything recorded happens on the largest one. Ask the user to keep only Chrome and Excel there and
  the terminal / Claude on the other display. `"display"` in feature.json overrides (`main`, `external`, a name).

### 1. Test cases → Excel sheet
- Source: the user's ticket, plan doc, PR, or a list they paste. Pick the essential cases; ask which to drop if
  there are many. Each case: `area` (group), `title` (2-5 words, shown in the video), `case` (what is done and what is
  expected — the QA sheet text), `narration` (first person, plain, ends with "Pass.").
- `"$TV" new <slug> "<Title>"` then write `feature.json` + `cases.json`; tester = the user's name.
- `"$TV" excel <slug> --open` and ask the user to check the sheet. Change cases only with their OK.

### 2. Prepare steps
- Fill `.env` (ask for logins you don't have; never print passwords back).
- Find stable test data in the local app/DB (ids, accounts, users) and write it at the top of steps.js.
  `prepare` and `cleanup` put data back so the run can repeat.
- One `T.case(n, title, fn)` per case, in id order. Every expectation is a `T.check(name, ok, detail)`.
  Click with `T.click(page, locator)` (drawn cursor), `T.point` to show something, `T.pause(1500)` on things worth seeing.
- Walsh apps: `const W = require(T.kit + '/adapters/walsh')(T)` gives login, switchRole, menu, QUBE switches, save.

### 3. Self-test (always before recording)
- `"$TV" dry <slug>` — fast, real Excel, no recording. Iterate with `--cases 3,5-7` while fixing.
- A failing check is either a bad step (fix steps.js) or a real bug in the app. Never weaken a check to hide a bug:
  report it to the user and let them decide (fix the app, change the case, or record it as Fail).
- Only a full passing dry run writes `out/dry-ok.json`; `tv record` refuses without it (and after any steps/cases change).

### 4. Record
- Ask the user first: the run takes over the recorded display and the mouse for ~10-20 min; they must not touch
  mouse or keyboard. Then `"$TV" record <slug>` (run in background, watch `out/run.log`).
- Afterwards it trims idle parts (`out/trimmed.mp4`) and writes `out/segments.json` (one segment per case with its
  narration). Report the per-case result from the log.

### 5. Voice + final video
- `"$TV" voice <slug>` opens Voice Studio (localhost:4321): the user reads each script and records it segment by
  segment (Space = record/stop, P = play). Voice is cleaned and levelled automatically; if a take is longer than its
  part of the video, the last frame is held.
- They click "Build final video" (or you run `"$TV" build <slug>`). Give them the path of the mp4.
- `"$TV" voice-stop` when done.

## Rules
- Nothing in the video may show Claude: do not use computer-use or Claude-in-Chrome during a recording; the kit's
  Chrome has no automation banner, and the menu bar is cropped. Keep chat/terminal windows off the recorded display.
- Narration and sheet text: plain words, the user's voice, no internal jargon.
- If a step needs a real click in Excel, use `T.X` (cliclick); never AppleScript `click` on VBA buttons.
- Results must be honest: the Excel button the runner clicks is the real outcome of the checks.
