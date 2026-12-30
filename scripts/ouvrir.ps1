# Lancé par l'icône StudyHub : démarre ce qui manque, puis affiche StudyHub dans sa fenêtre.
# N'utilise que des commandes PowerShell, sans classe .NET : Windows les limite sur les PC où le
# contrôle des applications est actif.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$project = Split-Path $PSScriptRoot -Parent
$data = Join-Path $env:LOCALAPPDATA 'StudyHub'
$built = Join-Path $data 'construit.txt'
Set-Location $project

function Stop-WithMessage($message) {
    Write-Host ''
    Write-Host $message -ForegroundColor Red
    Read-Host 'Appuie sur Entrée pour fermer' | Out-Null
    exit 1
}

function Find-File($paths) {
    $paths | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}

function Test-Address($address) {
    try {
        Invoke-WebRequest $address -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop | Out-Null
        return $true
    } catch {
        return $false
    }
}

# Docker peut rester muet pendant son démarrage : la question est abandonnée après 15 secondes.
function Test-Docker {
    $process = Start-Process $docker -ArgumentList 'version' -NoNewWindow -PassThru `
        -RedirectStandardOutput (Join-Path $data 'docker.txt') `
        -RedirectStandardError (Join-Path $data 'docker-erreur.txt')
    $process.Handle | Out-Null    # Sans cette lecture, Windows PowerShell oublie le code de sortie.
    Wait-Process -InputObject $process -Timeout 15 -ErrorAction SilentlyContinue
    if (-not $process.HasExited) {
        Stop-Process -InputObject $process -Force -ErrorAction SilentlyContinue
        return $false
    }
    return $process.ExitCode -eq 0
}

# Une ligne par fichier source : si rien n'a changé, inutile de reconstruire les images.
function Get-Fingerprint {
    $skipped = '[\\/](node_modules|target|dist|pdfjs|test-results|playwright-report)[\\/]'
    $files = Get-ChildItem backend, frontend -Recurse -File -Force |
        Where-Object { $_.FullName -notmatch $skipped }
    $files += Get-Item compose.yaml
    ($files | Sort-Object FullName | Get-FileHash | ForEach-Object { "$($_.Hash) $($_.Path)" }) -join "`n"
}

function Get-Port {
    if ((Get-Content .env -Raw) -match '(?m)^STUDYHUB_PORT=(\d+)') { return $Matches[1] }
    return '8090'
}

New-Item -ItemType Directory -Force $data | Out-Null
Write-Host 'StudyHub' -ForegroundColor Cyan
Write-Host ''

# Un seul démarrage à la fois : un second clic s'efface devant le premier.
$others = @(Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*-File*ouvrir.ps1*' } | Sort-Object CreationDate, ProcessId)
if ($others.Count -gt 1 -and $others[0].ProcessId -ne $PID) {
    Write-Host 'StudyHub démarre déjà dans une autre fenêtre.'
    Start-Sleep -Seconds 4
    exit 0
}

# 1. Ollama. Il démarre pendant que Docker se prépare, et StudyHub s'ouvre même sans lui.
$ollama = Join-Path $env:LOCALAPPDATA 'Programs/Ollama/ollama app.exe'
if (Test-Address 'http://127.0.0.1:11434/api/version') {
    Write-Host '[1/3] Ollama : prêt'
} elseif (Test-Path -LiteralPath $ollama) {
    Start-Process $ollama -ArgumentList 'hidden'
    Write-Host '[1/3] Ollama : il démarre en arrière-plan, une à trois minutes'
} else {
    Write-Host "[1/3] Ollama : pas installé, StudyHub s'ouvre sans IA locale"
}

# 2. Docker Desktop, installé pour tout l'ordinateur ou pour ce compte seulement.
$docker = Find-File @((Join-Path $env:ProgramFiles 'Docker/Docker/resources/bin/docker.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs/DockerDesktop/resources/bin/docker.exe'))
$desktop = Find-File @((Join-Path $env:ProgramFiles 'Docker/Docker/Docker Desktop.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs/DockerDesktop/Docker Desktop.exe'))
if (-not $docker) {
    Stop-WithMessage "Docker Desktop n'est pas installé : https://www.docker.com/products/docker-desktop/"
}
# docker compose cherche ses propres outils à côté de docker.exe.
$env:PATH = "$(Split-Path $docker -Parent)$(if ($env:OS) { ';' } else { ':' })$env:PATH"
if (-not (Test-Docker)) {
    if (-not $desktop) { Stop-WithMessage "Docker Desktop ne s'ouvre pas. Ouvre-le toi-même, puis réessaie." }
    Write-Host '[2/3] Docker Desktop : il démarre, une à deux minutes'
    Start-Process $desktop
    $limit = (Get-Date).AddMinutes(5)
    while (-not (Test-Docker)) {
        if ((Get-Date) -gt $limit) {
            Stop-WithMessage 'Docker Desktop ne répond pas après 5 minutes. Ouvre sa fenêtre : il attend peut-être une réponse de ta part.'
        }
        Start-Sleep -Seconds 2
    }
}
Write-Host '[2/3] Docker Desktop : prêt'

# 3. Les conteneurs : la base, puis le serveur, puis l'interface.
if (-not (Test-Path .env)) {
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'demarrer.ps1') -ConfigurationSeule
    if (-not (Test-Path .env)) { Stop-WithMessage "La configuration n'est pas terminée. Réessaie." }
}
$fingerprint = Get-Fingerprint
$known = if (Test-Path -LiteralPath $built) { (Get-Content -LiteralPath $built -Raw).Trim() }
if ($fingerprint -eq $known) {
    Write-Host '[3/3] StudyHub : démarrage'
    & $docker compose up -d --wait
} else {
    Write-Host '[3/3] StudyHub : préparation de cette version, parfois plusieurs minutes'
    & $docker compose up -d --wait --build
}
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage "StudyHub n'a pas démarré. Le texte ci-dessus dit pourquoi. Si le port est déjà utilisé, ferme l'autre programme ou change STUDYHUB_PORT dans .env."
}
Set-Content -LiteralPath $built $fingerprint -Encoding UTF8

$port = Get-Port
$address = "http://localhost:$port"
$limit = (Get-Date).AddMinutes(1)
# PowerShell perd deux secondes à essayer localhost en IPv6 : la question passe par 127.0.0.1.
while (-not (Test-Address "http://127.0.0.1:$port")) {
    if ((Get-Date) -gt $limit) { Stop-WithMessage "StudyHub a démarré, mais $address ne répond pas." }
    Start-Sleep -Seconds 1
}

# Repère le partage de connexion du téléphone, pour la synchronisation. Sans fenêtre, et sans effet ailleurs.
Start-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    "`"$(Join-Path $PSScriptRoot 'reseau.ps1')`"", '-Adresse', "http://127.0.0.1:$port"

# 4. Une fenêtre sans onglets ni barre d'adresse, avec Edge, Brave ou Chrome. Sinon, le navigateur habituel.
$browser = Find-File @(foreach ($name in 'Microsoft/Edge', 'BraveSoftware/Brave-Browser', 'Google/Chrome') {
    foreach ($root in ${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA) {
        foreach ($file in 'msedge.exe', 'brave.exe', 'chrome.exe') {
            if ($root) { Join-Path $root "$name/Application/$file" }
        }
    }
})
if ($browser) {
    Start-Process $browser -ArgumentList "--app=$address"
} else {
    Start-Process $address
}
