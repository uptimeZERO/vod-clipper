# Windows distribution review

**Status for 0.1.0 - test builds.** Review the generated notices and vendor terms before publishing either ZIP.

## Project licence

VOD Clipper's original code uses the [MIT licence](LICENSE). Include the copyright and permission notice in copies and substantial portions. The ZIP contains LICENSE.txt. Each dependency keeps its own terms, including the NVIDIA libraries. MIT allows proprietary derivatives.

## What the Windows build contains

This review uses the staging list in `scripts/package-windows.ps1`, the runtime imports, both Cargo dependency trees and the npm lockfile. It is a release checklist, not a complete third-party notices file or legal clearance.

| Component                                        | Finding and action before distribution                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js                                          | The build copies Node and downloads the matching upstream licence. Preserve the complete [Node licence and third-party notices](https://github.com/nodejs/node/blob/main/LICENSE) for the shipped version.                                                                                                                                                                                                          |
| React, React DOM, Scheduler, Lucide and Tauri JS | Include applicable copyright and licence texts for the code embedded by Vite. Preserve both ISC and MIT notices from Lucide. Verify against the final bundle, including any injected helpers.                                                                                                                                                                                                                       |
| Tauri, Rust libraries and speech workers         | Collect exact-version notices and required source for the linked dependencies, including the Rust runtime and embedded native code. The current build copies whisper-rs and whisper.cpp licences. Check ggml and native dependencies too. Retain Apache notices where provided, along with required MIT, BSD, Unicode and other notices.                                                                            |
| MPL 2.0 dependencies                             | Third-party.txt identifies the MPL components and links to exact-version source archives. Verify that recipients can access the sources and that any local changes are included. See [Mozilla's guidance](https://www.mozilla.org/en-US/MPL/2.0/FAQ/).                                                                                                                                                              |
| Microsoft Visual C++ runtime                     | The ZIP excludes the runtime DLLs. Direct users to the [official x64 runtime](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) when needed.                                                                                                                                                                                                                                                |
| WebView2                                         | The ZIP uses the system runtime. Check the loader in the final EXE against [Microsoft's distribution requirements](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution). The Rust bindings have their own MIT notice.                                                                                                                                                                   |
| NVIDIA CUDA 12.8                                 | The NVIDIA build ships cudart64_12.dll, cublas64_12.dll and cublasLt64_12.dll. Attachment A lists those library families and allows versioned names. [NVIDIA's agreement](https://docs.nvidia.com/cuda/archive/12.8.1/eula/index.html) sections 1.1.2 and 2.6 impose conditions including application-only access and consistent downstream terms. Copying the EULA alone does not establish compliance. See below. |
| FFmpeg, FFprobe and speech models                | These are downloaded separately on first use. The locked media packages declare GPL terms. The app runs separate executables and verifies the package archives. Keep these downloads distinct from the release assets. Review [FFmpeg licensing](https://ffmpeg.org/legal.html) and model terms before mirroring or bundling any of them.                                                                           |

### NVIDIA decision

The optional NVIDIA ZIP retains the three runtime libraries listed above and the CUDA terms. Confirm that the distribution meets NVIDIA's application-only use and downstream requirements before sharing. If these conditions cannot be met, distribute only the CPU ZIP once its shared dependencies are cleared.

### Repeat the inventory

Run from the checkout used to build the release. Review the resolved files and native binaries as well as package metadata. The trees include some build-time code and can miss dependencies embedded inside another package.

```powershell
cargo tree --locked --manifest-path src-tauri/Cargo.toml --features installed -e normal --prefix none --format '{p} | {l}'
cargo tree --locked --manifest-path worker/Cargo.toml --features cuda -e normal --prefix none --format '{p} | {l}'
npm.cmd ls --all
```

## Signing the Windows builds

Signing establishes publisher identity and detects later file changes. [Windows can still show a warning](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation). A ZIP does not sign its contents. The SHA-256 files are integrity checks and do not identify the publisher.

1. Choose a public-trust code-signing provider and complete its identity checks. Check [Microsoft eligibility](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) or the [SignPath Foundation conditions](https://signpath.org/terms). SignPath requires a prior release and restricts proprietary components. A self-signed certificate only helps on devices configured to trust it.
2. Keep the signing key in the provider's service or hardware token. Limit CI signing access to approved release builds. Do not put a private key in the repository.
3. The [packaging script](scripts/package-windows.ps1) signs only staged copies of the desktop app and workers when configured. It verifies the expected certificate and timestamp before packaging, then hashes the archive. See [release instructions](RELEASING.md).
4. Verify the expected publisher and timestamp on a clean Windows machine. Exercise launch, export, transcription and upgrade before publishing.

For a certificate already accessible to Windows SignTool, use a Windows SDK developer shell. Set the certificate thumbprint and RFC 3161 timestamp URL supplied by the provider first. Cloud providers may require their own client or additional options. See the [SignTool reference](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool).

```powershell
signtool sign /sha1 $env:SIGNING_CERT_THUMBPRINT /fd SHA256 /tr $env:TIMESTAMP_URL /td SHA256 .\vod-clipper.exe
if ($LASTEXITCODE) { throw 'Signing or timestamping failed' }
signtool verify /pa /all /v /tw .\vod-clipper.exe
if ($LASTEXITCODE) { throw 'Signature or timestamp verification failed' }
```

The `/sha1` argument identifies the certificate by thumbprint. The file digest and timestamp digest both use SHA-256.
