# Mini-serveur local en lecture seule : sert le dossier du projet sur http://localhost:8765/
# Usage : powershell -File outils\serveur-local.ps1   (Ctrl+C pour arrêter)
param([int]$Port = 8765, [string]$Racine = (Resolve-Path "$PSScriptRoot\..").Path)

$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8';
            '.json' = 'application/json'; '.webp' = 'image/webp'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.svg' = 'image/svg+xml' }
$ecoute = New-Object Net.HttpListener
$ecoute.Prefixes.Add("http://localhost:$Port/")
$ecoute.Start()
Write-Host "Serveur pret : http://localhost:$Port/tracker/"
try {
    while ($ecoute.IsListening) {
        $ctx = $ecoute.GetContext()
        $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'))
        if ($rel -eq '' -or $rel.EndsWith('/')) { $rel += 'index.html' }
        $chemin = [IO.Path]::GetFullPath((Join-Path $Racine $rel))
        $rep = $ctx.Response
        if ($chemin.StartsWith($Racine, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $chemin -PathType Leaf)) {
            $octets = [IO.File]::ReadAllBytes($chemin)
            $ext = [IO.Path]::GetExtension($chemin).ToLower()
            $rep.ContentType = if ($types[$ext]) { $types[$ext] } else { 'application/octet-stream' }
            $rep.Headers.Add('Cache-Control', 'no-store')
            $rep.OutputStream.Write($octets, 0, $octets.Length)
        } else {
            $rep.StatusCode = 404
        }
        $rep.Close()
    }
} finally { $ecoute.Stop() }
