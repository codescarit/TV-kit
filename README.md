# Test Video Kit

Use this kit to make a test-round video for any feature. Claude does most of the work:

1. It puts the test cases into the QA test sheet (Excel).
2. It writes Playwright steps for each case.
3. It runs the whole round once to check itself (dry run).
4. It records the real run. Chrome tests the app and Excel gets Pass/Fail clicked case by case.
5. It cuts out the idle parts of the recording.
6. You read a script for each case in Voice Studio, and it builds the final mp4.

You need a Mac with macOS 15 or later, Google Chrome, Microsoft Excel and Homebrew. A second display is best: the run is recorded on one display, and the terminal and Claude stay on the other.

## Install (once per Mac)

In Claude Code:

```
/plugin marketplace add <git url or local path of this repo>
/plugin install test-video@walsh-test-video
/test-video:setup
```

`/test-video:setup` runs `tv setup`:

- It installs node, ffmpeg, cliclick and Playwright.
- It builds the recorder (`~/Applications/TestRec.app`).
- It adds `tv` to `~/.local/bin`.
- It then checks every permission, opens the right System Settings pane for each missing one and tells you what to turn on:
  - Accessibility and Automation for your terminal app (Terminal, iTerm, Cursor or VS Code)
  - Screen Recording for TestRec
  - Macros in Excel

Run `tv doctor` until it prints `ALL GOOD`. Doctor also calibrates Excel, so don't touch the mouse while it runs.

## Make a video for a feature

Do these from your project folder. Feature folders go in `./test-videos/<slug>/`; set `TV_HOME` to put them somewhere else.

```
/test-video:new  <feature, ticket link, or where the cases are>
/test-video:record <slug>
/test-video:voice  <slug>
```

Or run the commands yourself:

| command | what it does |
|---|---|
| `tv new <slug> "Title"` | creates a feature folder from the template |
| `tv excel <slug> --open` | builds the QA sheet from `cases.json` |
| `tv dry <slug> [--cases 2,5-7]` | fast self-test with Excel, not recorded; must pass in full before recording |
| `tv run <slug>` | runs at video speed, not recorded |
| `tv record <slug>` | records the run, then trims it to `out/trimmed.mp4` and writes `out/segments.json` |
| `tv voice <slug>` | opens Voice Studio at localhost:4321 to record a take per segment and build the final video |
| `tv build <slug>` | builds the final video without the UI |
| `tv status <slug>` | shows progress |
| `tv doctor` / `tv check-excel` | checks this Mac again |

During `tv record`, keep your hands off the mouse and keyboard.

## Feature folder

```
feature.json   title, ticket, tester, display, intro/setup/done/outro narration
cases.json     [{ id, area, title, case, narration }]  ids 1..n
steps.js       prepare / open / setup / cases / cleanup   (see kit/templates/feature/steps.js)
.env           logins + paths, git-ignored
out/           base.xlsm, run.log, results.json, raw.mov, trimmed.mp4, segments.json, voice/
<Title> — Test Cases.xlsm, <Title> — Test Round 1.mp4
```

`plugin/examples/role-permissions-manager/` is a complete real example with 17 cases.

## How it stays clean

- **Hiding automation.** Chrome starts without the "controlled by automated software" bar. The cursor you see in Chrome is drawn into the page. Excel is clicked with the real mouse, so its VBA buttons work.
- **Menu bar.** It is cropped out of the video.
- **Display.** Only the chosen display is recorded: the largest one by default. Set `"display"` in feature.json to `main`, `external` or a display name to change it.
- **Honest results.** A case is marked Pass only when every `T.check` in it passed. `tv record` refuses to run until a full dry run has passed with the current steps and cases.

## Layout

```
.claude-plugin/marketplace.json
plugin/
  .claude-plugin/plugin.json
  skills/test-video/SKILL.md     the workflow Claude follows
  commands/                      /test-video:setup | new | record | voice
  kit/bin/tv                     CLI
  kit/setup/                     setup.sh, doctor.sh
  kit/recorder/                  rec.swift (ScreenCaptureKit) + build.sh
  kit/runner/                    run.js, lib.js (cursor, checks, recording), excel.js (calibrated clicks), screens.js
  kit/adapters/walsh.js          QA app + QUBE helpers
  kit/excel/                     template.xlsm (QA sheet with VBA) + fill.py
  kit/video/trim.py              idle-cut, crop, segments
  kit/voice-studio/              voiceover UI + final build
  kit/templates/feature/         starting files for a new feature
  examples/
```
