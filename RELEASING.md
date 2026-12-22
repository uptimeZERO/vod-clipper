# Releasing VOD Clipper for Windows

**Before sharing any build**, complete the [distribution review](DISTRIBUTION.md). The Windows workflow produces test builds and a draft. Neither a successful build nor a signature establishes redistribution rights.

A branch is a workspace. A tag such as `v0.1.0` names one commit. A GitHub Release gives that version a page with notes and downloads. GitHub also lists source archives. Friends should download one Windows ZIP.

## First release

1. Review the changes on `release-0.1`. Commit them, push the branch and open a pull request into `main`.
2. Review [the download instructions](releases/v0.1.0.md). Confirm the version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` is `0.1.0`. Merge when ready.
3. On GitHub, open **Actions → Prepare Windows release → Run workflow**. Choose **main**. Manual workflows must be on the default branch. The build uses a Windows runner and may consume Actions minutes. The NVIDIA compilation can take a while.
4. The workflow runs the checks, builds two unsigned ZIPs, downloads the build artifacts in a separate job, verifies SHA-256 checksums and creates a **draft** targeting the exact commit selected when the workflow started. It needs repository contents write access in the draft job. It never publishes automatically.
5. Open **Releases** and edit the draft. Confirm the target commit, notes, both ZIPs and both checksum files. Test the downloads before publishing. If you rerun after a failed draft, check for an existing draft before creating another.
6. Choose **Publish release** when ready. GitHub creates the release tag. Share the release page with anyone who has repository access.

## Before publishing

- Test on Windows x64 without Node, Rust, CUDA tools or Visual Studio installed. Try the CPU ZIP first. Install WebView2 and the Visual C++ x64 runtime if missing. Check extraction and launch, a sample recording, transcript model download, offline demo, editable Resolve import and removal of the extracted folder. Repeat on an NVIDIA machine and confirm the reported device.
- Verify that saved preferences and jobs survive an upgrade. The packaged app uses a separate data directory from source builds. Windows Credential Manager entries are shared with the source app on the same Windows account.
- Review third-party distribution notices and signing before public distribution. These builds are unsigned. Packaging includes Node.js, native workers, JavaScript dependencies and, for the NVIDIA build, CUDA runtime libraries. FFmpeg and FFprobe are fetched separately from the npm registry with integrity checks. No keys, models, recordings or local preferences should be in the ZIP.

## Build locally

Use the [Windows source prerequisites](README.md#windows-setup) and PowerShell in the project directory.

```powershell
npm.cmd ci
npm.cmd run precommit:check
npm.cmd run setup:cpu
npm.cmd run package:windows
```

For the larger NVIDIA ZIP, build the same architectures as the release workflow. This can also run on a build machine without an NVIDIA GPU.

```powershell
$env:CMAKE_CUDA_ARCHITECTURES = '75;80;86;89;90;100;120'
npm.cmd run setup:speech
npm.cmd run package:windows:nvidia
```

Each build stages an explicit list of files, gathers dependency notices, tests the runtime outside the checkout and creates a ZIP and a SHA-256 file in `dist-release`. Build with internet access. The ZIP includes a runtime folder that must remain beside the app. The files in `runtime/licenses` include the generated third-party notices and links to Rust crate sources. Review them before publishing.

## Signing policy

The hosted workflow produces explicitly **unsigned** test ZIPs for a draft. No signing key is stored in GitHub. Checksum files detect corruption, but anyone who can replace both files can also replace the checksum.

For a signed public build, use a trusted code-signing certificate available in the current user's Windows Personal store and the x64 Windows SDK SignTool. Set both variables in a local PowerShell session with your provider's values. The thumbprint identifies the certificate, not the private key.

```powershell
$env:SIGNING_CERT_THUMBPRINT = '<40 hexadecimal characters>'
$env:TIMESTAMP_URL = '<provider RFC 3161 URL>'
npm.cmd run package:windows
npm.cmd run package:windows:nvidia
```

Run those commands at the exact draft commit after building the workers above. Setting only one variable or failing any signature check stops packaging. With neither variable set the ZIP name ends in `-unsigned.zip`. A verified signed build ends in `-signed.zip`. Never substitute a self-signed certificate for a trusted publisher.

To publish signed builds, replace both unsigned ZIPs and their checksum files in the draft with the signed outputs. Update the filename and publisher information in the notes. Verify the extracted signatures and checksums before publishing. Keep third-party signatures intact.

## Next version

For a fix after publication, use a new version such as `0.1.1`. Update both desktop version fields and the Rust lockfile, add `releases/v0.1.1.md` and repeat the review and draft process. Keep published tags on their original commits.
