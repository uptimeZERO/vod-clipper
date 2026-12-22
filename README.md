# VOD Clipper

VOD Clipper helps you find moments worth editing in a recorded stream and brings them into DaVinci Resolve as an editable timeline. It runs on Windows.

## How it works

1. **Drop in your recording.** You can use the full stream or pick a few moments by entering their start and end times.
2. **Want help finding highlights?** The app can turn speech into a transcript on your computer. You can then ask Gemini or OpenAI to suggest moments, such as funny reactions or interesting stories. Review the suggestions and keep the ones you like.
3. **Finish in Resolve.** Import the timeline and adjust each cut. Every clip links to the original recording, so you can drag an edge back to include the setup or forward to catch the reaction.

**Keep the original recording in place.** The timeline points to that file instead of creating separate video files.

Transcription and timeline export work locally without an API key. Optional online analysis sends transcript text and your instructions to the provider after you confirm the estimated cost. Your video and audio stay on your computer.

## Try your first timeline

[Set up the Windows app](#windows-setup) once. Then try a short clip you already know.

1. Open **VOD Clipper.exe** in the extracted folder. If running from source, double-click **VOD Clipper.cmd** and leave the launcher window open.
2. Drag your video onto **Source recording** or click **Browse files**.
3. Click **Add range**. For a recording over a minute long, try `00:30` to `01:00`.
4. Click **Export timeline**, then **Open folder**.
5. In DaVinci Resolve, choose **File → Import → Timeline** and open `selects.xml`. Allow Resolve to import the source recording.

You should see a 30-second clip. Try dragging its left edge back a few seconds to reveal more of the original footage.

## Choose your next step

- [Create a transcript](#create-a-transcript) to read or save the dialogue.
- [Find highlights](#find-highlights) to get a shortlist from a long stream.
- [Edit clip ranges](#edit-clip-ranges) to use your own timestamps or a saved list.
- [Troubleshoot a run](#troubleshooting) if analysis stops or a recording fails to export.
- [Use PowerShell](#powershell) to automate the workflow.

## Windows setup

### Download a release

Under Assets on the [releases page](../../releases), choose **cpu-unsigned.zip** for the smaller download or **nvidia-unsigned.zip** for NVIDIA acceleration with CPU fallback. Choose **Extract All** and open **VOD Clipper.exe**. Keep the runtime folder beside it. Windows may warn about the unsigned app.

If missing, install [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) and the [Visual C++ x64 runtime](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) from Microsoft.

Keep an internet connection for first use. The app downloads the media tools and your chosen speech model as needed. App settings, models and default jobs live under `%LOCALAPPDATA%\VOD Clipper Data`. You can skip the source setup below.

### Run from source

The launcher builds the app on your PC. Before the first launch, install the following tools.

- Node.js 24 with npm
- Rust with Cargo
- Visual Studio Build Tools with C++ and the Windows SDK
- Microsoft Edge WebView2 Runtime

Open the project folder and double-click **VOD Clipper.cmd**. The first launch needs internet access and may take a few minutes to download dependencies and build the app.

### Optional transcription setup for source builds

Double-click **Setup transcription.cmd** once. Choose **NVIDIA CUDA** for a compatible NVIDIA graphics card or **CPU only** for other computers. The NVIDIA option includes a CPU fallback.

Setup needs Windows `curl` and `tar`. Allow several minutes for the download and build. You don't need Python or a separate CUDA installation.

## Create a transcript

1. Drop in your recording. Select the audio track that contains your commentary. The app selects a single mixed track automatically.
2. Try **Base** and **Test 1 minute** to check the result. The first use downloads the selected English speech model. You can work offline once it's saved.
3. Click **Transcribe or resume** to process the whole recording.
4. Open **Review transcript** to check the text and timestamps against the recording. Speech recognition can miss words or get the timing wrong.

**Only want the transcript?** Choose **Save transcript as…** to copy `transcript.json` wherever you like. A one-minute test only contains the sample, so finish the full transcription first. You can return later with **Load transcript**.

## Find highlights

Start with a transcript. If you already have one, you can load it without opening the video. You'll need the matching recording to apply the suggestions.

1. In **Find highlights → Settings**, choose Gemini or OpenAI, select a model, enter your API key and save. To try the controls for free, choose **Offline demo**. It produces examples without analysing the dialogue.
2. Choose what you're looking for, such as **Funny moments**. Read the instruction and adjust it if you like.
3. Click **Review cost and requests**. Check the provider, number of requests and estimated cost. **Confirm paid analysis** shares the selected track's transcript, including other people's speech, and your instructions with the provider.
4. Review the ranked quotes and the reason for each suggestion. A high score means the moment is worth checking first.
5. Click **Use suggested ranges**. The app checks the recording and asks before replacing existing ranges. Adjust or remove clips, then **Export timeline**.

### Save your own instructions

Editing a built-in instruction creates a custom copy. Give it a name when prompted. Next time, choose **Save** to update your copy or **Save as new** to keep both versions. You can rename or delete custom instructions and reset unsaved edits.

### Adjust the timing

The app adds five seconds on each side by default. For delayed reactions, it starts at the earlier of the setup or 20 seconds before the first spoken reaction. Change these defaults globally or for one instruction. Adjusting this extra time reuses successful responses.

### Send the whole transcript

By default, the app sends about 15 minutes of dialogue per request, with one minute of overlap to catch moments near the boundaries. It can split large sections further.

Clear **Split transcript into windows** to send the entire transcript in one request. The app includes segment IDs, timestamps and text, leaving out local paths and file fingerprints. If the transcript may exceed the model's limit, the app stops before sending it.

## Edit clip ranges

- **Add range** accepts `MM:SS` or `HH:MM:SS.mmm`. Leave the list empty for one full-length editable clip.
- **Load JSON** replaces the list with [saved ranges](examples/ranges.json) or a previous `cuts.json`. Changing the recording keeps the list, so check the times before exporting.
- **Change** lets you choose where to save exports. Each desktop export gets a new timestamped folder under `jobs` or your chosen folder. Long recordings can take a while to scan.

## Troubleshooting

### Analysis stopped or showed HTTP 503

HTTP 503 means the provider was unavailable. The app sends one request at a time. If one fails, it keeps completed suggestions and skips further requests. Wait a little, then choose **Review cost and requests** again. Check the number of new requests before confirming.

The app never retries paid requests automatically. It reuses completed results when the provider, model, instructions and transcript content match. A cancelled or failed request may still be billed. Check your provider dashboard for actual charges.

### Transcription stopped or switched to CPU

Use **Transcribe or resume** with the same recording, output folder, audio track, model and CPU setting. The app reads the recording again to verify it and resumes from the last completed section.

If you see a CPU fallback warning, check your NVIDIA driver and available GPU memory. Rerun **Setup transcription.cmd** after changing graphics cards.

### The suggested ranges won't load

Check that the selected video is the original recording for this transcript. If the transcript has no matching fingerprint, review `ranges.json` manually before importing it via **Load JSON**.

### Export failed or audio seems out of sync

Check the [recording requirements](#recording-requirements). If the app reports a small audio offset, check sync near the beginning, middle and end of the timeline in Resolve.

## Costs and privacy

### Settings and API keys

The app remembers the model for each provider. **Check model access** requests model information without sending dialogue. It can't confirm that your account can generate results.

Save the current key before switching providers. To replace a key, enter a new one and save. To remove it, tick **Forget** and save. The desktop stores keys separately in Windows Credential Manager. If no key is saved, it checks `GEMINI_API_KEY` or `OPENAI_API_KEY`. Forgetting a key leaves environment variables in place.

Preferences and custom instructions live in the Git-ignored `.local/analysis.json`. API keys are excluded. Keep secrets out of instructions.

### Saved results

**Open transcript folder** shows `transcript.json` and its checkpoints. The `analysis-…` folder under your chosen output location contains the latest `candidates.json`, `ranges.json` and `run.json`, plus run history and cached responses. These files can contain private speech. Treat them like the recording.

### Spending limits

The optional limit is per confirmed run. The local guard refuses a run whose reserved cost exceeds the limit and rechecks before each request. It estimates input from the UTF-8 request size and reserves one token per byte plus 2,048 tokens of overhead. Estimates assume 1,024 output tokens and each request caps output at 4,096 tokens. The limit guards application requests at the configured rates. It cannot guarantee the provider's final invoice. Check current account pricing, taxes, tier and provider budget controls before use.

Model rates in `src/preferences.ts` use standard text pricing from [Gemini](https://ai.google.dev/gemini-api/docs/pricing), [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) and [GPT-5.4](https://developers.openai.com/api/docs/models/gpt-5.4). GPT-5.4 uses higher rates beyond 272,000 input tokens. Availability depends on your project. A model lookup does not verify generation access.

## Recording requirements

Export scans video packet timestamps across the recording. Allow time for the full read. Use one progressive, square-pixel, unrotated CFR video with mono or stereo audio at a shared sample rate. Frame zero is the first video presentation timestamp. Consistent whole-millisecond rounding is supported. The timestamp scan assumes one packet per frame and has a 128 MiB output limit.

Audio that starts within one frame of the picture stays linked to the original file. A warning reports any difference. Check sync near the beginning, middle and end in Resolve. No audio is shifted or rendered. Unknown starts, larger start or end differences, timestamp gaps and rate inconsistencies stop export. See `timing` in source.json for the video origin and per-stream audio offsets in seconds.

### Export files

| Output                 | How to use it                                                                                                                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| source.json            | Check raw streams, offsets, dimensions, duration, rational rate and timecode. Missing source timecode defaults to zero.                                                                                                |
| cuts.csv and cuts.json | Review by rank. startMs and endMs are the request. sourceIn and sourceOut are actual frames rounded outward and clamped. start and end are record frames. Both ends are exclusive. recordTime is non-drop HH:MM:SS:FF. |
| selects.xml            | Import the entire shortlist in chronological order. Overlapping selections retain repeated footage.                                                                                                                    |

## PowerShell

Run these commands from the project folder. For timeline export, you only need Node.js 24 and npm. Install dependencies once with `npm.cmd ci`. The project includes FFmpeg and FFprobe.

### Export your own recording

Copy [the range list](examples/ranges.json). Put highest priority first. Give each entry a unique stable ID beginning with a letter or digit and containing only ASCII letters, digits, periods, underscores or hyphens. Use integer milliseconds from the first video frame. Start is inclusive and end exclusive. No padding is added. Omit unwanted entries to export a subset.

```powershell
npm.cmd run vodclip -- inspect "D:\VODs\Friday.mp4"
npm.cmd run vodclip -- export "D:\VODs\Friday.mp4" .\friday.json "D:\Clips\Friday"
```

### Transcribe a recording

Use `npm.cmd run setup:speech` or `npm.cmd run setup:cpu` for the one-time setup. From the project folder, replace the example stream index with the one reported by `tracks`.

```powershell
npm.cmd run vodclip -- tracks "D:\VODs\Friday.mp4"
npm.cmd run vodclip -- benchmark "D:\VODs\Friday.mp4" --audio-stream 1 --model base.en --start-ms 1200000
npm.cmd run vodclip -- transcribe "D:\VODs\Friday.mp4" --audio-stream 1 --model base.en --out jobs
npm.cmd run vodclip -- transcript "jobs\transcript-<key>\transcript.json"
```

Add `--cpu` to force CPU inference. Omit `--start-ms` to benchmark from the beginning. Press Ctrl+C to stop and repeat the same command to resume. The `transcript` command reads saved segments without needing the source or worker. For a timing diagnostic, `node scripts/check-sync.ts "D:\VODs\Friday.mp4" 1` compares three one-second samples against a continuous audio decode. Silence can make the comparison inconclusive.

### Analyse a transcript

The CLI reads the same preferences and takes credentials from environment variables only. Set the corresponding variable through your shell's secret management. Never put a key in a command argument or JSON file.

```powershell
npm.cmd run vodclip -- analyse "D:\Clips\Friday\transcript.json" --offline
npm.cmd run vodclip -- analyse "D:\Clips\Friday\transcript.json" --dry-run
npm.cmd run vodclip -- analyse "D:\Clips\Friday\transcript.json" --confirm <approval-from-preview>
```

Replace the placeholder with the approval value printed by the dry run. Include the same options on both commands. Use `--full` to disable splitting, `--out` to change output parent and `--config` to load another preferences file. Changed inputs or newly cached windows require a fresh preview. Re-running with the same confirmed options can be chargeable if a previous request failed.

### Generate a demo recording

The demo uses Windows Arial. You can also open the generated MOV in the desktop app.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run fixture
npm.cmd run vodclip -- inspect "jobs/demo/Demo & café.mov"
npm.cmd run vodclip -- export "jobs/demo/Demo & café.mov" examples/ranges.json jobs/demo/selects
```

If the demo MOV already exists, skip fixture generation. To generate another, use `npm.cmd run fixture -- jobs/demo2`. Export requires a new output directory with an existing parent. Use a different destination on each run. The absolute file URL is specific to the source location at export time.

## Technical reference

### Desktop app

The React app is built by Vite and runs locally in Tauri 2. It uses the system WebView2 runtime without shipping a browser. Dropped files retain their original paths. The app and CLI share the Node.js exporter. Timeline export and transcription work locally. Online highlight discovery is optional.

### Transcription engine

The app uses Rust with whisper-rs and whisper.cpp. Setup downloads checksum-pinned CMake, Ninja, libclang and, for GPU builds, CUDA 12.8 components under `.local`. The available English models are Tiny, Base, Small and Medium. The app verifies the SHA-256 hash of each [model download](https://huggingface.co/ggerganov/whisper.cpp).

FFmpeg pipes temporary 16 kHz mono PCM through memory. No speech WAV goes into the timeline. Windows of two minutes have up to three seconds of extra audio on either side. Segment midpoints assign them to a window and matching overlapping lines are deduplicated across boundaries. A cancellation loses at most the unfinished window of inference. Each completed window and the final transcript are written atomically. The recording hash, stream and transcription settings determine the cache folder. Benchmarks use separate folders. Changes to clip ranges do not affect transcription.

### NVIDIA build options

The NVIDIA option queries `nvidia-smi` for the compute capabilities of installed cards, then checks those targets against the bundled compiler. Multiple matching cards share one build target. If detection fails or the compiler does not recognise a target, setup uses whisper.cpp's broader compatibility build, which can take longer. Rerun setup after changing GPUs. For a manual build you can set `$env:CMAKE_CUDA_ARCHITECTURES = '75;86;89'` in PowerShell before running `npm.cmd run setup:speech`. Use numeric targets supported by the local compiler. Acceleration still requires a compatible NVIDIA driver and enough available GPU memory. The CPU worker remains available when CUDA cannot run.

## Development checks

See [Releasing VOD Clipper](RELEASING.md) for Windows builds and GitHub drafts.

For development, `npm.cmd start` builds and launches the desktop app. `npm.cmd run build` type-checks and builds the UI. `npm.cmd run test:desktop` builds the UI and tests the Tauri host's connection to the Node.js exporter with temporary media. Timeline export from PowerShell needs only Node.js and npm.

Run `npm.cmd ci` after cloning. The npm prepare script installs Husky's local Git hooks. On every commit, Husky checks the whole working tree with Oxlint and Oxfmt, then runs TypeScript checks, Node tests, a Vite build and the Rust desktop integration test. This requires the desktop build tools listed above. Unstaged changes can affect the result. The hook leaves your source files and staging area untouched.

| Command                       | Purpose                                   |
| ----------------------------- | ----------------------------------------- |
| `npm.cmd run lint`            | Run Oxlint and fail on warnings or errors |
| `npm.cmd run format`          | Apply Oxfmt to project files              |
| `npm.cmd run format:check`    | Check formatting without rewriting files  |
| `npm.cmd run precommit:check` | Run all checks without committing         |
| `npm.cmd run prepare`         | Reinstall the hook if needed              |

## Licence

VOD Clipper's original code is licensed under the [MIT licence](LICENSE). Third-party components retain their own licences. See the [distribution review](DISTRIBUTION.md) before sharing binaries.

## Resolve checklist

For a frame-by-frame verification, use the [demo recording](#generate-a-demo-recording) in a disposable DaVinci Resolve Free project. Record the Resolve version and results.

1. Set 1280×720 and 30 fps, with timeline start 00:00:00:00. Import the demo MOV. Check that the source starts at 01:00:00:00 and has stereo audio.
2. Build a reference timeline manually from numbered frames 360–539 and 1050–1289 inclusive. Put them back to back. Export the timeline as Final Cut Pro 7 XML. Compare file URL, full duration, timecodes, 30 timebase, FALSE NTSC flag, in/out, track layout and links with selects.xml.
3. In a fresh project use File → Import → Timeline and choose selects.xml. Allow Resolve to import the source. Check that the file is online, the frame fills the viewer correctly and the timeline runs for 14 seconds. At record 00:00:06:00 expect frame 1050. Check that the white bar and beep coincide each second.
4. With linked selection enabled, move the second clip and its audio together at least 15 seconds later onto empty timeline space. Drag its left edge back 10 seconds. Expect frame 750 and matching sound. Extend the right edge by five seconds. Expect last frame 1439. Scrub and play through both extensions to check sync and available context.
5. If import or trimming fails, retain both cut lists and the reference XML. Record the discrepancy before changing interchange formats. XML parsing alone cannot establish Resolve compatibility.
