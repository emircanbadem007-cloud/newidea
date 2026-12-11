$ErrorActionPreference = "Stop"

$gameRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$basePath = $gameRoot.TrimEnd("\") + "\"
$port = 8000
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("http://127.0.0.1:$port/")

try {
    $listener.Start()
}
catch {
    Write-Error "Der lokale Spielserver konnte nicht auf Port $port starten. Schließe eine andere Instanz und versuche es erneut. $($_.Exception.Message)"
    exit 1
}

$address = "http://127.0.0.1:$port/"
Write-Host "Fieldrun läuft unter $address" -ForegroundColor Green
Write-Host "Beenden mit Strg+C." -ForegroundColor DarkGray
Start-Process $address

$contentTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css" = "text/css; charset=utf-8"
    ".js" = "text/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".obj" = "text/plain; charset=utf-8"
    ".mtl" = "text/plain; charset=utf-8"
}

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        try {
            $relativePath = [System.Uri]::UnescapeDataString($context.Request.Url.AbsolutePath.TrimStart("/"))
            if ([string]::IsNullOrWhiteSpace($relativePath)) {
                $relativePath = "index.html"
            }

            $filePath = [System.IO.Path]::GetFullPath((Join-Path $gameRoot $relativePath))
            if (-not $filePath.StartsWith($basePath, [System.StringComparison]::OrdinalIgnoreCase)) {
                $context.Response.StatusCode = 403
                $context.Response.Close()
                continue
            }
            if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
                $context.Response.StatusCode = 404
                $context.Response.Close()
                continue
            }

            $extension = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
            $context.Response.ContentType = $contentTypes[$extension]
            $context.Response.Headers.Add("Cache-Control", "no-store")
            $bytes = [System.IO.File]::ReadAllBytes($filePath)
            $context.Response.ContentLength64 = $bytes.Length
            $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
            $context.Response.Close()
        }
        catch {
            Write-Warning "Anfrage konnte nicht verarbeitet werden: $($_.Exception.Message)"
            $context.Response.Abort()
        }
    }
}
finally {
    $listener.Stop()
    $listener.Close()
}
