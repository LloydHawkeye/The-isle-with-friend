# Prépare les données locales du tracker à partir de l'instantané téléchargé (aucune requête réseau).
# Tout est inclus dans des fichiers .js ou des images, pour que tracker/index.html marche en double-clic (file://).
# Usage : powershell -File outils\generer-donnees.ps1
param(
    [string]$Sources = "$PSScriptRoot\..\travail\sources\islelivemap",
    [string]$Reference = "$PSScriptRoot\..\travail\captures\1.webp",
    [string]$Cible = "$PSScriptRoot\..\tracker\donnees"
)
$utf8 = New-Object Text.UTF8Encoding $false
New-Item -ItemType Directory -Force $Cible, "$Cible\icones" | Out-Null

$json = [IO.File]::ReadAllText("$Sources\GatewayMapLayers.json")
[IO.File]::WriteAllText("$Cible\gateway-couches.js", "window.GATEWAY_COUCHES = $json;`n", $utf8)
Copy-Item -LiteralPath "$Sources\GatewayMap.webp" -Destination "$Cible\GatewayMap.webp" -Force
Copy-Item -Path "$Sources\icones\*.png" -Destination "$Cible\icones" -Force

# Apercu leger de la carte (1950 px, ~0,5 Mo) : chez un ami, il s'affiche en quelques secondes, puis la carte complete
# (6,7 Mo) le remplace. Demande Python avec Pillow (pip install pillow).
# Si la carte complete change de taille, mettre a jour CARTE (largeur, hauteur) dans tracker\js\app.js.
$apercu = 'import sys; from PIL import Image; im = Image.open(sys.argv[1]); w = 1950; ' +
    'im.resize((w, round(im.size[1] * w / im.size[0])), Image.LANCZOS).save(sys.argv[2], ''WEBP'', quality=70, method=6); ' +
    'print(''carte complete'', im.size[0], ''x'', im.size[1])'
& python -c $apercu "$Cible\GatewayMap.webp" "$Cible\GatewayMap-apercu.webp"
if ($LASTEXITCODE -ne 0) { Write-Warning 'Apercu de la carte non genere : installe Pillow (pip install pillow) puis relance.' }

# Icones regroupees en un seul .js (data URLs) : un seul fichier a recevoir quand un ami heberge,
# au lieu de 35 petites requetes dont certaines echouaient (la carte affichait alors des points).
$lignes = Get-ChildItem -LiteralPath "$Cible\icones" -Filter *.png | Sort-Object Name | ForEach-Object {
    "  '$($_.BaseName)': 'data:image/png;base64," + [Convert]::ToBase64String([IO.File]::ReadAllBytes($_.FullName)) + "',"
}
[IO.File]::WriteAllText("$Cible\icones.js", "window.GATEWAY_ICONES = {`n" + ($lignes -join "`n") + "`n};`n", $utf8)

# Capture TAB de référence (1920x1080) en data URL : lisible par le canvas même en file://.
# Elle est versionnée (tracker/reference/) : l'outil marche sans aucune préparation.
if (Test-Path -LiteralPath $Reference) {
    $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($Reference))
    New-Item -ItemType Directory -Force "$Cible\..\reference" | Out-Null
    [IO.File]::WriteAllText("$Cible\..\reference\tab-1080p.js", "window.ISLE_REFERENCE_TAB = 'data:image/webp;base64,$b64';`n", $utf8)
}
Remove-Item -LiteralPath "$Cible\reference-tab.js", "$Cible\reference-tab-1080p.webp" -ErrorAction SilentlyContinue

Get-ChildItem -LiteralPath $Cible -File | Select-Object Name, Length
"icones : " + (Get-ChildItem -LiteralPath "$Cible\icones").Count
