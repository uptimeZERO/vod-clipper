param([switch]$Cuda)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if ((node -p "process.platform+'-'+process.arch+'-'+process.versions.node.split('.')[0]") -ne 'win32-x64-24') {
    throw 'Use Windows x64 with Node.js 24.'
}
$version = (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
$flavor = if ($Cuda) { 'nvidia' } else { 'cpu' }
$stage = "target/setup-$flavor-$([guid]::NewGuid())"
$runtime = "src-tauri/$stage"
New-Item -ItemType Directory -Path "$runtime/src", "$runtime/licenses" -Force | Out-Null
# Stage only known runtime files. Never bundle the working tree, jobs or .local.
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
$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
$crt = Get-ChildItem "$vs/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT" -Directory | Sort-Object FullName | Select-Object -Last 1
if (!$crt) { throw 'Visual C++ x64 redistributables missing' }
$workers = @{cpu='cpu'}
if ($Cuda) {
    $workers.cuda = 'cuda-75-80-86-89-90-100-120'
    Copy-Item .local/cuda/LICENSE "$runtime/licenses/CUDA.txt"
}
foreach ($kind in $workers.Keys) {
    $dest = "$runtime/worker/target/$kind/release"
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item "worker/target/$($workers[$kind])/release/vod-whisper.exe" $dest
    foreach ($dll in 'msvcp140','vcruntime140','vcruntime140_1') {
        Copy-Item "$($crt.FullName)/$dll.dll" $dest
    }
    if ($kind -eq 'cuda') {
        foreach ($dll in 'cublas64_12','cublasLt64_12','cudart64_12') {
            Copy-Item ".local/cuda/bin/$dll.dll" $dest
        }
    }
}
node scripts/smoke-installer.ts $runtime
if ($LASTEXITCODE) { throw 'Runtime smoke test failed' }
$config = @{bundle=@{active=$true;targets=@('nsis');resources=@{$stage='runtime'};windows=@{
    webviewInstallMode=@{type='downloadBootstrapper'}
    nsis=@{installMode='currentUser';compression='zlib'}
}}}
$config | ConvertTo-Json -Depth 8 | Set-Content "src-tauri/$stage.json" -Encoding ASCII
& node_modules\.bin\tauri.cmd build --features installed --config "src-tauri/$stage.json" -- --locked
if ($LASTEXITCODE) { throw 'Installer build failed' }
$output = "src-tauri/target/release/bundle/nsis/VOD Clipper_${version}_x64-setup.exe"
$artifact = "dist-release/VOD-Clipper-$version-windows-x64-$flavor-setup.exe"
New-Item -ItemType Directory -Force -Path dist-release | Out-Null
Copy-Item -LiteralPath $output -Destination $artifact
$hash = (Get-FileHash $artifact -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $(Split-Path $artifact -Leaf)" | Set-Content "$artifact.sha256" -Encoding ASCII
Write-Output $artifact
