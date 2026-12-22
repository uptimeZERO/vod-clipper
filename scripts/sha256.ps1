# Windows PowerShell may inherit a module path from pwsh without Get-FileHash.
function Get-ReleaseSha256([string]$Path) {
    $file = Get-Item -LiteralPath $Path -ErrorAction Stop
    $algorithm = [System.Security.Cryptography.SHA256]::Create()
    try {
        $stream = $file.OpenRead()
        try {
            return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
        } finally {
            $stream.Dispose()
        }
    } finally {
        $algorithm.Dispose()
    }
}
