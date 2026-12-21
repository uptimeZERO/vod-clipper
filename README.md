# VOD Clipper

VOD Clipper creates an experimental Final Cut Pro 7 XML timeline for Resolve from a local recording. Each edit references the full recording. Keep it in place. No isolated videos, effects, transitions or automatic editorial changes are produced. See [progress](PROGRESS.md) for verification status.

## Windows desktop app

1. Double-click **VOD Clipper.cmd** in the project folder. The launcher builds from source using Node.js 24, npm, Rust with Cargo, Visual Studio C++ build tools and the Windows SDK. It uses the installed Microsoft Edge WebView2 runtime. On a fresh checkout, allow a few minutes and internet access to download dependencies and compile the Rust host. Leave the launcher window open while using the app.
2. Drop a VOD onto **Source recording** or click **Browse files**. To try the local fixture, use `jobs/demo/Pav & café.mov` if present.
3. Leave **Clip ranges** empty for one full-length editable clip, or choose **Add range** to enter your own start and end times. Use `HH:MM:SS.mmm` or `MM:SS`. **Load JSON** replaces the list with [existing ranges](examples/ranges.json) or a previous cuts.json. Replacing the recording retains the current list. Review it before export.
4. Click **Export timeline**. Each export creates a fresh timestamped folder under `jobs` or the parent you choose with **Change**. The full timestamp scan may take a while on long recordings.
5. Click **Open folder** and import `selects.xml` into Resolve. See the [verification checklist](#resolve-checklist).

The React app is built by Vite and runs locally in Tauri 2. It uses the system WebView2 runtime without shipping a browser. Dropped files retain their original paths. No server, upload or media copy is required. The app and CLI share the Node.js exporter. This milestone does not find highlights automatically.

For development, `npm.cmd start` builds and launches the desktop app. `npm.cmd run build` type-checks and builds the UI. `npm.cmd run test:desktop` builds the UI and tests the Tauri host's connection to the Node.js exporter with temporary media. The PowerShell CLI below needs only Node.js and npm.

## Development checks

Run `npm.cmd ci` after cloning. The npm prepare script installs Husky's local Git hooks. On every commit, Husky checks the whole working tree with Oxlint and Oxfmt, then runs TypeScript checks, Node tests, a Vite build and the Rust desktop integration test. This requires the desktop build tools listed above. Unstaged changes can affect the result. The hook leaves your source files and staging area untouched.

| Command                       | Purpose                                   |
| ----------------------------- | ----------------------------------------- |
| `npm.cmd run lint`            | Run Oxlint and fail on warnings or errors |
| `npm.cmd run format`          | Apply Oxfmt to project files              |
| `npm.cmd run format:check`    | Check formatting without rewriting files  |
| `npm.cmd run precommit:check` | Run all checks without committing         |
| `npm.cmd run prepare`         | Reinstall the hook if needed              |

## Windows demo with PowerShell

Use Node.js 24 with npm in PowerShell from the repository root. The npm dependencies include FFmpeg and FFprobe. The fixture uses Windows Arial. After installation, processing and tests run locally.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run fixture
npm.cmd run vodclip -- inspect "jobs/demo/Pav & café.mov"
npm.cmd run vodclip -- export "jobs/demo/Pav & café.mov" examples/ranges.json jobs/demo/selects
```

If the demo MOV already exists, skip fixture generation. To generate another, use `npm.cmd run fixture -- jobs/demo2`. Export requires a new output directory with an existing parent. Use a different destination on each run. The absolute file URL is specific to the source location at export time.

## Your recording

Copy [the range list](examples/ranges.json). Put highest priority first. Give each entry a unique stable ID beginning with a letter or digit and containing only ASCII letters, digits, periods, underscores or hyphens. Use integer milliseconds from the first video frame. Start is inclusive and end exclusive. No padding is added. Omit unwanted entries to export a subset.

```powershell
npm.cmd run vodclip -- inspect "D:\VODs\Friday.mp4"
npm.cmd run vodclip -- export "D:\VODs\Friday.mp4" .\friday.json "D:\Clips\Friday"
```

Export scans video packet timestamps across the recording. Allow time for the full read. Use one progressive, square-pixel, unrotated CFR video with mono or stereo audio at a shared sample rate. Frame zero is the first video presentation timestamp. Consistent whole-millisecond rounding is supported. The timestamp scan assumes one packet per frame and has a 128 MiB output limit.

Audio that starts within one frame of the picture stays linked to the original file. A warning reports any difference. Check sync near the beginning, middle and end in Resolve. No audio is shifted or rendered. Unknown starts, larger start or end differences, timestamp gaps and rate inconsistencies stop export. See `timing` in source.json for the video origin and per-stream audio offsets in seconds.

| Output                 | How to use it                                                                                                                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| source.json            | Check raw streams, offsets, dimensions, duration, rational rate and timecode. Missing source timecode defaults to zero.                                                                                                |
| cuts.csv and cuts.json | Review by rank. startMs and endMs are the request. sourceIn and sourceOut are actual frames rounded outward and clamped. start and end are record frames. Both ends are exclusive. recordTime is non-drop HH:MM:SS:FF. |
| selects.xml            | Import the entire shortlist in chronological order. Overlapping selections retain repeated footage.                                                                                                                    |

## Resolve checklist

Use a new disposable local project in DaVinci Resolve Free. Record the actual build and results in [PROGRESS.md](PROGRESS.md).

1. Set 1280×720 and 30 fps, with timeline start 00:00:00:00. Import the demo MOV. Check that the source starts at 01:00:00:00 and has stereo audio.
2. Build a reference timeline manually from numbered frames 360–539 and 1050–1289 inclusive. Put them back to back. Export the timeline as Final Cut Pro 7 XML. Compare file URL, full duration, timecodes, 30 timebase, FALSE NTSC flag, in/out, track layout and links with selects.xml.
3. In a fresh project use File → Import → Timeline and choose selects.xml. Allow Resolve to import the source. Check that the file is online, the frame fills the viewer correctly and the timeline runs for 14 seconds. At record 00:00:06:00 expect frame 1050. Check that the white bar and beep coincide each second.
4. With linked selection enabled, move the second clip and its audio together at least 15 seconds later onto empty timeline space. Drag its left edge back 10 seconds. Expect frame 750 and matching sound. Extend the right edge by five seconds. Expect last frame 1439. Scrub and play through both extensions to check sync and available context.
5. If import or trimming fails, retain both cut lists and the reference XML. Record the discrepancy before changing interchange formats. XML parsing alone cannot establish Resolve compatibility.
