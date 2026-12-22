param([switch]$CpuOnly)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/sha256.ps1"
Set-Location (Join-Path $PSScriptRoot '..')
$base = Join-Path (Get-Location) '.local'
New-Item -ItemType Directory -Force -Path $base | Out-Null

function Install-Archive($url, $sha, $destination, $strip) {
    $zip = Join-Path $base ($url.Split('/')[-1])
    if (!(Test-Path -LiteralPath $zip) -or (Get-ReleaseSha256 $zip) -ne $sha) {
        curl.exe -fL --retry 2 --silent --show-error $url -o $zip
        if ($LASTEXITCODE -ne 0 -or (Get-ReleaseSha256 $zip) -ne $sha) { throw "Download or checksum failed for $url" }
    }
    New-Item -ItemType Directory -Force -Path $destination | Out-Null
    tar.exe -xf $zip -C $destination --strip-components $strip
    if ($LASTEXITCODE -ne 0) { throw "Extraction failed for $zip" }
}

Install-Archive 'https://github.com/Kitware/CMake/releases/download/v3.31.8/cmake-3.31.8-windows-x86_64.zip' '81aa9964dbabd71fe02e7ec50472fd3ad56138c49944515ece9001efbff8d719' "$base\cmake" 1
Install-Archive 'https://github.com/ninja-build/ninja/releases/download/v1.13.1/ninja-win.zip' '26a40fa8595694dec2fad4911e62d29e10525d2133c9a4230b66397774ae25bf' "$base\ninja" 0
Install-Archive 'https://api.nuget.org/v3-flatcontainer/libclang.runtime.win-x64/20.1.2/libclang.runtime.win-x64.20.1.2.nupkg' '9abc7f0a31ff399d5482812b3633a8be64a21b1770f094822fb9af9eddef1e24' "$base\clang" 0
if (!$CpuOnly) {
    $parts = @{
        'cuda_nvcc-12.8.93'='9fdc70b4271ed9aad4d64cd7076a7d96ec36512d074b9995fe638de669197391'
        'cuda_cudart-12.8.90'='4a39058fd8519444a81cfc7ae055d136f48d1a31ffa41ae255b35b2edd61e13b'
        'cuda_cccl-12.8.90'='bd8548fa1ae82f92910bebc3079e14bd58c5a92aa64596d46bd610a478cb39d7'
        'libcublas-12.8.4.1'='57a470112cec7e112c95253dde8b3c7184d795dbd92b0bde77a4cb7f8c94c8aa'
    }
    foreach ($part in $parts.Keys) {
        $name,$version = $part.Split('-')
        Install-Archive "https://developer.download.nvidia.com/compute/cuda/redist/$name/windows-x86_64/$name-windows-x86_64-$version-archive.zip" $parts[$part] "$base\cuda" 1
    }
}
