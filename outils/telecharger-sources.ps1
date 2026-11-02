# Télécharge l'instantané de données de carte (dépôt MIT klong-dev/IsleLiveMap) dans travail/sources/.
# Usage personnel uniquement. Rien n'est exécuté : ce sont des images et du texte.
# Usage : powershell -File outils\telecharger-sources.ps1
param([string]$Cible = "$PSScriptRoot\..\travail\sources\islelivemap")

$base = 'https://raw.githubusercontent.com/klong-dev/IsleLiveMap/main'
$fichiers = @(
    'src/TheIsleOverlay.App/Assets/GatewayMap.webp', 'src/TheIsleOverlay.App/Assets/GatewayMap.SOURCE.md',
    'src/TheIsleOverlay.App/Assets/GatewayMapLayers.json', 'src/TheIsleOverlay.App/Assets/MutationCatalog.vi.json',
    'tools/myislemap-import/README.md', 'tools/myislemap-import/snapshot/raw/aiSpawn.js',
    'tools/myislemap-import/snapshot/raw/mapData.js', 'tools/myislemap-import/snapshot/raw/roads.js',
    'tools/myislemap-import/snapshot/raw/water.js', 'LICENSE'
)
New-Item -ItemType Directory -Force $Cible, "$Cible\icones" | Out-Null
foreach ($f in $fichiers) {
    Invoke-WebRequest -UseBasicParsing -Uri "$base/$f" -OutFile (Join-Path $Cible (Split-Path $f -Leaf))
}
# Icônes PNG listées dans le fichier de couches
$couches = Get-Content -Raw -LiteralPath "$Cible\GatewayMapLayers.json" -Encoding utf8 | ConvertFrom-Json
foreach ($i in $couches.icons) {
    Invoke-WebRequest -UseBasicParsing -Uri "$base/src/TheIsleOverlay.App/$($i.runtimeAsset)" -OutFile "$Cible\icones\$($i.key).png"
}
Get-ChildItem -LiteralPath $Cible -Recurse -File | Measure-Object Length -Sum | Select-Object Count, Sum
