# Releasing VOD Clipper for Windows

A branch is a workspace. A tag such as `v0.1.0` names one commit. A GitHub Release gives that version a page with notes and downloads. GitHub also lists source archives. Friends should download one setup executable.

## First release

1. Review the changes on `release-0.1`. Commit them, push the branch and open a pull request into `main`.
2. Review [the download instructions](releases/v0.1.0.md). Confirm the version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` is `0.1.0`. Merge when ready.
3. On GitHub, open **Actions → Prepare Windows release → Run workflow**. Choose **main**. Manual workflows must be on the default branch. The build uses a Windows runner and may consume Actions minutes. The NVIDIA compilation can take a while.
4. The workflow runs the checks, builds two installers, downloads the build artifacts in a separate job, verifies SHA-256 checksums and creates a **draft** targeting the exact commit selected when the workflow started. It needs repository contents write access in the draft job. It never publishes automatically.
5. Open **Releases** and edit the draft. Confirm the target commit, notes, both installers and both checksum files. Test the downloads before publishing. If you rerun after a failed draft, check for an existing draft before creating another.
6. Choose **Publish release** when ready. GitHub creates the release tag. Share the release page with anyone who has repository access.

## Before publishing

- Test on Windows x64 without Node, Rust, CUDA tools or Visual Studio installed. Try the CPU installer first. Check the Start menu shortcut, a sample recording, transcript model download, offline demo, editable Resolve import and uninstall. Repeat on an NVIDIA machine and confirm the reported device.
- Verify that saved preferences and jobs survive an upgrade. The installed app uses a separate data directory from source builds. Windows Credential Manager entries are shared with the source app on the same Windows account.
- Review third-party distribution notices and signing before public distribution. These builds are unsigned. Packaging includes Node.js, native workers, Microsoft runtime libraries and, for the NVIDIA build, CUDA runtime libraries. FFmpeg and FFprobe are fetched separately from the npm registry with integrity checks. No keys, models, recordings or local preferences should be in the installer.

## Build locally

Use the [Windows source prerequisites](README.md#windows-setup) and PowerShell in the project directory.

```powershell
npm.cmd ci
npm.cmd run precommit:check
npm.cmd run setup:cpu
npm.cmd run installer
```

For the larger NVIDIA installer, build the same architectures as the release workflow. This can also run on a build machine without an NVIDIA GPU.

```powershell
$env:CMAKE_CUDA_ARCHITECTURES = '75;80;86;89;90;100;120'
npm.cmd run setup:speech
npm.cmd run installer:nvidia
```

Each build stages an explicit file list, tests the runtime outside the checkout, then creates a per-user Tauri NSIS installer and a checksum in `dist-release`. Build with internet access. The checksum can be compared with `Get-FileHash -Algorithm SHA256` in PowerShell.

## Next version

For a fix after publication, use a new version such as `0.1.1`. Update both desktop version fields and the Rust lockfile, add `releases/v0.1.1.md` and repeat the review and draft process. Keep published tags on their original commits.
