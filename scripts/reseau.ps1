# Note les réseaux auxquels cet ordinateur est connecté, pour que StudyHub reconnaisse le partage de connexion du
# téléphone : dans Docker, il ne les voit pas. Lancé par ouvrir.ps1, sans fenêtre. N'ouvre et ne modifie rien.
# Une ligne par réseau : adresse de la passerelle|nom. Sur un partage de connexion, la passerelle est le téléphone.
param([string]$Adresse = 'http://127.0.0.1:8090')
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$folder = Join-Path (Split-Path $PSScriptRoot -Parent) 'reseau'
$file = Join-Path $folder 'reseau.txt'
New-Item -ItemType Directory -Force $folder | Out-Null

# Un seul à la fois : le plus ancien reste.
$others = @(Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" |
    Where-Object { $_.CommandLine -like '*-File*reseau.ps1*' } | Sort-Object CreationDate, ProcessId)
if ($others.Count -gt 1 -and $others[0].ProcessId -ne $PID) { exit 0 }

function Get-Networks {
    $profiles = @(Get-NetConnectionProfile)
    foreach ($route in @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -AddressFamily IPv4)) {
        $name = ($profiles | Where-Object { $_.InterfaceIndex -eq $route.InterfaceIndex } | Select-Object -First 1).Name
        if ($name) { "$($route.NextHop)|$name" }
    }
}

$known = $null
$silent = 0
while ($true) {
    $current = @(Get-Networks | Sort-Object -Unique) -join "`n"
    if ($current -ne $known) {
        Set-Content -LiteralPath $file -Value $current -Encoding UTF8
        $known = $current
    }
    Start-Sleep -Seconds 5
    # StudyHub arrêté depuis environ cinq minutes : ce script n'a plus de raison de tourner.
    try {
        Invoke-WebRequest $Adresse -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop | Out-Null
        $silent = 0
    } catch {
        $silent++
    }
    if ($silent -gt 40) { exit 0 }
}
