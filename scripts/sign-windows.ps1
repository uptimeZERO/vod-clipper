function Get-ReleaseSigner {
    if (!$env:SIGNING_CERT_THUMBPRINT -and !$env:TIMESTAMP_URL) { return }
    if ($env:SIGNING_CERT_THUMBPRINT -notmatch '^[0-9a-f]{40}$' -or $env:TIMESTAMP_URL -notmatch '^https?://[^\s]+$') {
        throw 'Signing requires both SIGNING_CERT_THUMBPRINT and TIMESTAMP_URL.'
    }
    $cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$env:SIGNING_CERT_THUMBPRINT" -ErrorAction Stop
    if (!$cert.HasPrivateKey) { throw 'The selected certificate has no accessible private key.' }
    $tool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
        Sort-Object FullName | Select-Object -Last 1
    if (!$tool) { throw 'Install SignTool from the Windows SDK.' }
    return $tool.FullName
}

function Protect-ReleaseExecutable([string]$Tool, [string]$Path) {
    & $Tool sign /sha1 $env:SIGNING_CERT_THUMBPRINT /fd SHA256 /tr $env:TIMESTAMP_URL /td SHA256 $Path
    if ($LASTEXITCODE) { throw "Signing failed for $Path" }
    & $Tool verify /pa /all /v /tw $Path
    if ($LASTEXITCODE) { throw "Verification failed for $Path" }
    $signature = Get-AuthenticodeSignature -LiteralPath $Path
    if ($signature.Status -ne 'Valid' -or !$signature.TimeStamperCertificate -or
        $signature.SignerCertificate.Thumbprint -ne $env:SIGNING_CERT_THUMBPRINT) {
        throw "Missing timestamp, untrusted signature or wrong publisher for $Path"
    }
}
