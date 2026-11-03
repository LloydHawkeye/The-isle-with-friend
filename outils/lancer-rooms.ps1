# Lance le tunnel Cloudflare puis le serveur de rooms, ouvre le tracker (en localhost : pseudo et couleur y sont retenus)
# et copie le lien public a envoyer aux amis. Tout s'arrete quand on appuie sur Entree (ou Ctrl+C).
# -Test : s'arrete juste apres le demarrage.
param([switch]$Test)
$racine = (Resolve-Path "$PSScriptRoot\..").Path
$port = 8765

$cloudflared = @("$env:ProgramFiles\cloudflared\cloudflared.exe", "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $cloudflared) { $c = Get-Command cloudflared -ErrorAction SilentlyContinue; if ($c) { $cloudflared = $c.Source } }
if (-not $cloudflared) { Write-Host 'cloudflared est introuvable. Installe-le avec : winget install Cloudflare.cloudflared'; return }
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { Write-Host 'Python est introuvable.'; return }

# Nettoie d'anciens processus restes ouverts
& "$PSScriptRoot\arreter-serveur.ps1" *> $null

$journal = Join-Path $env:TEMP 'isleplus-tunnel.log'
Remove-Item $journal -ErrorAction SilentlyContinue
$tunnel = Start-Process $cloudflared -ArgumentList 'tunnel', '--url', "http://localhost:$port" -WindowStyle Hidden -PassThru -RedirectStandardError $journal
$serveur = $null

try {
    Write-Host 'Demarrage du tunnel...'
    # Le tunnel donne son adresse publique : le serveur en a besoin pour fabriquer le lien d'invitation.
    $url = $null
    for ($i = 0; $i -lt 60 -and -not $url; $i++) {
        Start-Sleep 1
        try { $m = Select-String -Path $journal -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1 } catch { $m = $null }
        if ($m) { $url = $m.Matches[0].Value }
    }
    if (-not $url) { Write-Host 'Le tunnel n''a pas donne d''adresse (internet ?).'; return }

    $serveur = Start-Process python -ArgumentList "`"$racine\outils\serveur-rooms.py`"", '--port', $port, '--public-url', $url -WindowStyle Hidden -PassThru
    $local = "http://localhost:$port/tracker/"
    for ($i = 0; $i -lt 20; $i++) {
        try { Invoke-WebRequest $local -UseBasicParsing -TimeoutSec 2 | Out-Null; break } catch { Start-Sleep 1 }
    }

    # Le tunnel doit etre connecte a Cloudflare avant de tester l'adresse publique (sinon Windows memorise un echec DNS)
    for ($i = 0; $i -lt 30; $i++) {
        try { if (Select-String -Path $journal -Pattern 'Registered tunnel connection' -Quiet) { break } } catch { }
        Start-Sleep 1
    }
    $lien = "$url/tracker/"
    $pret = $false
    for ($i = 0; $i -lt 40 -and -not $pret; $i++) {
        try { $pret = (Invoke-WebRequest $lien -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200 } catch { Start-Sleep 1 }
    }
    Set-Clipboard $lien
    Write-Host ''
    Write-Host '=============================================================='
    Write-Host ' Le tracker s''ouvre sur ton PC (localhost) : nouvelle session, pseudo et couleur retenus.'
    Write-Host ' Cree la room, puis clique sur "Copier le lien" pour tes amis.'
    Write-Host ''
    Write-Host ' Adresse publique (deja copiee dans le presse-papier) :'
    Write-Host "   $lien"
    Write-Host '=============================================================='
    if (-not $pret) { Write-Host 'Attention : l''adresse publique ne repond pas encore, les amis devront attendre un peu.' }
    Start-Process $local
    Write-Host ''
    if (-not $Test) { Read-Host 'Appuie sur Entree pour TOUT ARRETER' | Out-Null }
} finally {
    $ids = @($tunnel.Id) + $(if ($serveur) { $serveur.Id })
    Stop-Process -Id $ids -Force -ErrorAction SilentlyContinue
    Write-Host 'Serveur et tunnel arretes.'
}
