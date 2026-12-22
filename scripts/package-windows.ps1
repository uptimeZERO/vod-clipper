param([switch]$Cuda)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/sha256.ps1"
. "$PSScriptRoot/sign-windows.ps1"
$signer = Get-ReleaseSigner
$status = if ($signer) { 'signed' } else { 'unsigned' }
Set-Location (Join-Path $PSScriptRoot '..')
if ((node -p "process.platform+'-'+process.arch+'-'+process.versions.node.split('.')[0]") -ne 'win32-x64-24') {
    throw 'Use Windows x64 with Node.js 24.'
}
$version = (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
$flavor = if ($Cuda) { 'nvidia' } else { 'cpu' }
& cargo build --locked --release --features installed --manifest-path src-tauri/Cargo.toml
if ($LASTEXITCODE) { throw 'Desktop build failed' }
$stage = "src-tauri/target/zip-$flavor-$([guid]::NewGuid())"
$runtime = "$stage/runtime"
New-Item -ItemType Directory -Path "$runtime/src", "$runtime/licenses" -Force | Out-Null
# Stage only known runtime files. Never bundle the working tree, jobs or .local.
Copy-Item -LiteralPath LICENSE -Destination "$stage/LICENSE.txt"
Copy-Item -LiteralPath src-tauri/target/release/vod-clipper.exe -Destination "$stage/VOD Clipper.exe"
Copy-Item -LiteralPath (Get-Command node.exe).Source -Destination "$runtime/node.exe"
$nodeVersion = node --version
curl.exe -fsSL --retry 2 "https://raw.githubusercontent.com/nodejs/node/$nodeVersion/LICENSE" -o "$runtime/licenses/Node.txt"
if ($LASTEXITCODE) { throw 'Could not retrieve Node.js license' }
$homeDir = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { "$env:USERPROFILE/.cargo" }
Copy-Item "$homeDir/registry/src/*/whisper-rs-0.16.0/LICENSE" "$runtime/licenses/whisper-rs.txt"
Copy-Item "$homeDir/registry/src/*/whisper-rs-sys-0.15.0/whisper.cpp/LICENSE" "$runtime/licenses/whisper.cpp.txt"
'{"type":"module"}' | Set-Content "$runtime/package.json" -Encoding ASCII
node -e "const {packages}=require('./package-lock.json'); const tools={}; for(const t of ['ffmpeg','ffprobe']) tools[t]=packages['node_modules/@'+t+'-installer/win32-x64']; console.log(JSON.stringify(tools))" | Set-Content "$runtime/media.json" -Encoding ASCII
if ($LASTEXITCODE) { throw 'Cannot read media packages from the lockfile' }
foreach ($name in 'analysis','audio','cli','desktop','export','media','models','moments','preferences','probe','providers','settings','speech','timing','transcribe','xml') {
    Copy-Item -LiteralPath "src/$name.ts" -Destination "$runtime/src/"
}
$workers = @{cpu='cpu'}
if ($Cuda) {
    $workers.cuda = 'cuda-75-80-86-89-90-100-120'
    Copy-Item .local/cuda/LICENSE "$runtime/licenses/CUDA.txt"
}
foreach ($kind in $workers.Keys) {
    $dest = "$runtime/worker/target/$kind/release"
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item "worker/target/$($workers[$kind])/release/vod-whisper.exe" $dest
    if ($kind -eq 'cuda') {
        foreach ($dll in 'cublas64_12','cublasLt64_12','cudart64_12') {
            Copy-Item ".local/cuda/bin/$dll.dll" $dest
        }
    }
}
node scripts/notices.ts $runtime $flavor
if ($LASTEXITCODE) { throw 'Third-party notice generation failed' }
if ($signer) {
    foreach ($kind in $workers.Keys) {
        Protect-ReleaseExecutable $signer "$runtime/worker/target/$kind/release/vod-whisper.exe"
    }
    Protect-ReleaseExecutable $signer "$stage/VOD Clipper.exe"
}
node scripts/smoke-runtime.ts $runtime
if ($LASTEXITCODE) { throw 'Runtime smoke test failed' }
$artifact = "dist-release/VOD-Clipper-$version-windows-x64-$flavor-$status.zip"
New-Item -ItemType Directory -Force -Path dist-release | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$temp = "$stage.zip"
[System.IO.Compression.ZipFile]::CreateFromDirectory((Resolve-Path $stage).Path, [IO.Path]::GetFullPath($temp), 'Fastest', $false)
Move-Item -LiteralPath $temp -Destination $artifact -Force
$hash = Get-ReleaseSha256 $artifact
"$hash  $(Split-Path $artifact -Leaf)" | Set-Content "$artifact.sha256" -Encoding ASCII
Write-Output $artifact
