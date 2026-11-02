# Calcule la conversion coordonnées du jeu -> position normalisée sur la carte (lecture seule).
# Usage : powershell -File outils\calibrer-carte.ps1
param(
    [string]$Sources = "$PSScriptRoot\..\travail\sources\islelivemap",
    [string]$Sortie = "$PSScriptRoot\..\travail\calibration-carte.txt"
)

function Lire-Json([string]$chemin, [string]$prefixe) {
    $t = [IO.File]::ReadAllText($chemin)
    if ($prefixe) { $d = $t.IndexOf($prefixe) + $prefixe.Length; $t = $t.Substring($d, $t.LastIndexOf(']') - $d + 1) }
    $t | ConvertFrom-Json
}

# Régression linéaire simple y = a + k*x
function Ajuster($xs, $ys) {
    $n = $xs.Count; $mx = ($xs | Measure-Object -Average).Average; $my = ($ys | Measure-Object -Average).Average
    $sxy = 0; $sxx = 0
    for ($i = 0; $i -lt $n; $i++) { $sxy += ($xs[$i] - $mx) * ($ys[$i] - $my); $sxx += ($xs[$i] - $mx) * ($xs[$i] - $mx) }
    $k = $sxy / $sxx; $a = $my - $k * $mx
    $err = 0; for ($i = 0; $i -lt $n; $i++) { $err = [Math]::Max($err, [Math]::Abs($a + $k * $xs[$i] - $ys[$i])) }
    [pscustomobject]@{ a = $a; k = $k; erreurMax = $err; n = $n }
}

$ue = Lire-Json "$Sources\aiSpawn.js" "window.MAP_AI_SPAWN_ZONES="
$norm = Lire-Json "$Sources\GatewayMapLayers.json"
$parNom = @{}; foreach ($z in $norm.aiSpawnZones) { $parNom[$z.name] = $z }

$ux = @(); $uy = @(); $nl = @(); $nt = @()
foreach ($z in $ue) {
    $m = $parNom[$z.label]; if (-not $m -or $m.points.Count -ne $z.points.Count) { continue }
    for ($i = 0; $i -lt $z.points.Count; $i++) {
        $ux += [double]$z.points[$i].x; $uy += [double]$z.points[$i].y
        $nl += [double]$m.points[$i].left; $nt += [double]$m.points[$i].top
    }
}
$fx = Ajuster $ux $nl   # Long (UE x) -> left
$fy = Ajuster $uy $nt   # Lat  (UE y) -> top

# Contrôle indépendant : water.js stocke x = Lat, y = Long (hypothèse à vérifier)
$eau = Lire-Json "$Sources\water.js" "const MAP_WATER_LABELS ="
$eauN = @{}; foreach ($w in $norm.waterLabels) { $eauN[$w.name] = $w }
$ctrl = foreach ($w in $eau) {
    $m = $eauN[$w.label]; if (-not $m) { continue }
    $l = $fx.a + $fx.k * [double]$w.y; $t = $fy.a + $fy.k * [double]$w.x
    "{0,-22} ecart left={1:N4} top={2:N4}" -f ($w.label -replace '<br>', ' '), ($l - $m.point.left), ($t - $m.point.top)
}

@(
    "Points d'ajustement : $($fx.n)"
    "left = $($fx.a) + Long * $($fx.k)   (erreur max $($fx.erreurMax))"
    "top  = $($fy.a) + Lat  * $($fy.k)   (erreur max $($fy.erreurMax))"
    ""
    "Controle sur les labels d'eau (x=Lat, y=Long) :"
) + $ctrl | Out-File -LiteralPath $Sortie -Encoding utf8
