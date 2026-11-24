# Lance le tunnel Cloudflare puis le serveur de rooms, ouvre le tracker (en localhost : pseudo et couleur y sont retenus)
# et copie le lien public a envoyer aux amis. Tout s'arrete quand on appuie sur Entree (ou Ctrl+C).
# Chaque etape affiche sa progression (temps ecoule, OK / ECHEC) : on voit tout de suite si quelque chose bloque.
# -Test : s'arrete juste apres le demarrage, sans ouvrir le navigateur.
param([switch]$Test)
$racine = (Resolve-Path "$PSScriptRoot\..").Path
$port = 8765
$ETAPES = 5

# ---------- Affichage de la progression ----------
# Une ligne par etape, reecrite sur place : [2/5 - 20 %] Texte... 7 s, puis OK ou ECHEC.
function Etape([int]$n, [string]$texte) {
    $script:etape = $n; $script:texteEtape = $texte; $script:debutEtape = Get-Date; $script:longueur = 0
    Afficher ''
}
function Afficher([string]$fin) {
    $s = [int]((Get-Date) - $script:debutEtape).TotalSeconds
    $pc = [int](($script:etape - 1) * 100 / $ETAPES)
    $ligne = "[{0}/{1} - {2,3} %] {3}... {4} s {5}" -f $script:etape, $ETAPES, $pc, $script:texteEtape, $s, $fin
    # Completee par des espaces jusqu'a la longueur de la version precedente : une ligne plus courte efface les restes.
    $script:longueur = [Math]::Max($script:longueur, $ligne.Length)
    Write-Host -NoNewline ("`r" + $ligne.PadRight($script:longueur))
}
function Terminer([bool]$ok) {
    if ($ok) { Afficher 'OK' } else { Afficher 'ECHEC' }
    Write-Host ''
    return $ok
}
# Repete $condition toutes les demi-secondes jusqu'a ce qu'elle reussisse, ou jusqu'a $max secondes.
function Attendre([scriptblock]$condition, [int]$max) {
    while (((Get-Date) - $script:debutEtape).TotalSeconds -lt $max) {
        if (& $condition) { return Terminer $true }
        Afficher "(max $max s)"
        Start-Sleep -Milliseconds 500
    }
    return Terminer $false
}

# ---------- Outils necessaires : Python et cloudflared (installes automatiquement avec winget s'ils manquent) ----------
function TrouverCloudflared {
    $c = @("$env:ProgramFiles\cloudflared\cloudflared.exe", "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe") |
        Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $c) { $g = Get-Command cloudflared -ErrorAction SilentlyContinue; if ($g) { $c = $g.Source } }
    return $c
}
# Python 3 qui fonctionne vraiment : le "python" de WindowsApps n'est qu'un raccourci vers le Microsoft Store.
function TrouverPython {
    $candidats = @(Get-Command python, python3 -All -ErrorAction SilentlyContinue | ForEach-Object { $_.Source }) +
        @(Get-ChildItem "$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe", "$env:ProgramFiles\Python3*\python.exe" -ErrorAction SilentlyContinue |
            Sort-Object FullName -Descending | ForEach-Object { $_.FullName })
    foreach ($p in $candidats) {
        if (-not $p -or $p -like '*\WindowsApps\*') { continue }
        try { & $p -c "import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)" 2>$null; if ($LASTEXITCODE -eq 0) { return $p } } catch { }
    }
    return $null
}
# Relit le PATH de Windows : un programme qui vient d'etre installe y figure sans relancer la fenetre.
function RafraichirPath {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Installer([string]$nom, [string]$id, [string[]]$options) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        Write-Host "$nom est introuvable et winget n'est pas disponible."
        Write-Host "Installe-le a la main (winget install $id), puis relance."
        return $false
    }
    Write-Host "$nom est introuvable."
    $r = Read-Host "L'installer automatiquement maintenant avec winget ($id) ? (O/n)"
    if ($r -and $r.Trim().ToLower() -notin @('o', 'oui', 'y', 'yes')) { return $false }
    Write-Host "Installation de $nom (Windows peut demander une autorisation)..."
    & winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements @options
    RafraichirPath
    return $true
}

$cloudflared = TrouverCloudflared
if (-not $cloudflared -and (Installer 'cloudflared' 'Cloudflare.cloudflared' @())) { $cloudflared = TrouverCloudflared }
if (-not $cloudflared) { Write-Host 'cloudflared reste introuvable : installe-le avec  winget install Cloudflare.cloudflared  puis relance.'; return }
$python = TrouverPython
if (-not $python -and (Installer 'Python' 'Python.Python.3.12' @('--scope', 'user'))) { $python = TrouverPython }
if (-not $python) { Write-Host 'Python reste introuvable : installe-le avec  winget install Python.Python.3.12  puis relance.'; return }

Write-Host 'Lancement de Isle with friends'
Write-Host ''

Etape 1 'Nettoyage des anciens processus'
& "$PSScriptRoot\arreter-serveur.ps1" *> $null
Terminer $true | Out-Null

$journal = Join-Path $env:TEMP 'isleplus-tunnel.log'
Remove-Item $journal -ErrorAction SilentlyContinue
# 127.0.0.1 et pas "localhost" : le serveur n'ecoute qu'en IPv4, et "localhost" essaie d'abord l'IPv6 (::1),
# ce qui coute ~2 s a chaque connexion sous Windows avant de se rabattre sur l'IPv4.
$tunnel = Start-Process $cloudflared -ArgumentList 'tunnel', '--url', "http://127.0.0.1:$port" -WindowStyle Hidden -PassThru -RedirectStandardError $journal
$serveur = $null
$script:url = $null

try {
    # Le tunnel donne son adresse publique : le serveur en a besoin pour fabriquer le lien d'invitation.
    Etape 2 'Demarrage du tunnel Cloudflare'
    $ok = Attendre {
        try { $m = Select-String -Path $journal -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1 } catch { $m = $null }
        if ($m) { $script:url = $m.Matches[0].Value }
        [bool]$script:url
    } 60
    if (-not $ok) { Write-Host 'Le tunnel n''a pas donne d''adresse : verifie ta connexion internet.'; return }

    Etape 3 'Demarrage du serveur'
    $journalServeur = Join-Path $env:TEMP 'isleplus-serveur.log'
    $serveur = Start-Process $python -ArgumentList "`"$racine\outils\serveur-rooms.py`"", '--port', $port, '--public-url', $script:url -WindowStyle Hidden -PassThru -RedirectStandardError $journalServeur
    $local = "http://localhost:$port/tracker/"   # pour le navigateur (pseudo et couleur sont retenus sous cette adresse)
    $ok = Attendre { try { Invoke-WebRequest "http://127.0.0.1:$port/tracker/" -UseBasicParsing -TimeoutSec 2 | Out-Null; $true } catch { $script:erreurServeur = $_.Exception.Message; $false } } 20
    if (-not $ok) {
        Write-Host "Le serveur ne repond pas sur le port $port."
        Write-Host "  processus python termine : $($serveur.HasExited)   derniere erreur : $script:erreurServeur"
        Get-Content $journalServeur -ErrorAction SilentlyContinue | Select-Object -Last 10 | ForEach-Object { Write-Host "  python> $_" }
        return
    }

    # Le tunnel doit etre connecte a Cloudflare avant de tester l'adresse publique (sinon Windows memorise un echec DNS)
    Etape 4 'Connexion du tunnel a Cloudflare'
    $ok = Attendre { try { Select-String -Path $journal -Pattern 'Registered tunnel connection' -Quiet } catch { $false } } 30

    # L'adresse est toute neuve : le DNS met quelques secondes a la connaitre. On interroge directement le DNS de
    # Cloudflare (1.1.1.1) : passer par Windows trop tot lui ferait memoriser "introuvable" pendant plusieurs minutes.
    Etape 5 'Mise en ligne de l''adresse publique'
    $lien = "$script:url/tracker/"
    $hote = ([Uri]$script:url).Host
    $pret = Attendre { try { [bool](Resolve-DnsName $hote -Server 1.1.1.1 -DnsOnly -QuickTimeout -ErrorAction Stop | Where-Object { $_.IPAddress }) } catch { $script:erreurPublique = $_.Exception.Message; $false } } 60
    if (-not $pret) { Write-Host "  derniere erreur : $script:erreurPublique" }

    # Copie faite par un petit processus qui se termine aussitot. Avec Set-Clipboard ici, cette fenetre restait proprietaire
    # du presse-papier pendant qu'elle attend Entree, sans jamais repondre a Windows : la copie suivante (le bouton
    # "Copier le lien" du tracker) attendait alors ~5 s, Firefox fige pendant ce temps.
    Start-Process "$PSHOME\powershell.exe" -ArgumentList '-NoProfile', '-Command', "Set-Clipboard -Value '$lien'" -WindowStyle Hidden -Wait
    Write-Host ''
    Write-Host '=============================================================='
    Write-Host ' PRET (100 %)'
    Write-Host ' Le tracker s''ouvre sur ton PC (localhost) : nouvelle session, pseudo et couleur retenus.'
    Write-Host ' Cree la room, puis clique sur "Copier le lien" pour tes amis.'
    Write-Host ''
    Write-Host ' Adresse publique (deja copiee dans le presse-papier) :'
    Write-Host "   $lien"
    Write-Host '=============================================================='
    if (-not $pret) { Write-Host 'Attention : l''adresse publique ne repond pas encore, les amis devront attendre un peu.' }
    if (-not $Test) { Start-Process $local }
    Write-Host ''
    if (-not $Test) { Read-Host 'Appuie sur Entree pour TOUT ARRETER' | Out-Null }
} finally {
    $ids = @($tunnel.Id) + $(if ($serveur) { $serveur.Id })
    Stop-Process -Id $ids -Force -ErrorAction SilentlyContinue
    Write-Host 'Serveur et tunnel arretes.'
}
