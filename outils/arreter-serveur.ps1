# Arrete le serveur de rooms (serveur-rooms.py) et le tunnel cloudflared s'ils tournent encore.
$a_arreter = Get-CimInstance Win32_Process | Where-Object {
    ($_.Name -eq 'python.exe' -and $_.CommandLine -like '*serveur-rooms.py*') -or
    ($_.Name -eq 'cloudflared.exe' -and ($_.CommandLine -like '*localhost:8765*' -or $_.CommandLine -like '*127.0.0.1:8765*'))
}
if (-not $a_arreter) { Write-Host 'Rien a arreter.'; return }
$a_arreter | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Write-Host 'Serveur et tunnel arretes.'
