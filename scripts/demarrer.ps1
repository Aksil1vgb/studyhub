# Démarre StudyHub : crée la configuration au premier lancement, puis ouvre l'application.
# -ConfigurationSeule : s'arrête après la configuration. L'application Windows s'occupe du reste.
param([switch]$ConfigurationSeule)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

function Stop-WithMessage($message) {
    Write-Host $message -ForegroundColor Red
    exit 1
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-WithMessage "Docker Desktop n'est pas installé. Installe-le depuis https://www.docker.com/products/docker-desktop/ puis relance."
}
cmd /c "docker info >nul 2>&1"
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage "Docker Desktop n'est pas démarré. Ouvre-le, attends qu'il soit prêt, puis relance."
}

if (-not (Test-Path .env)) {
    $bytes = New-Object byte[] 24
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $password = -join ($bytes | ForEach-Object { $_.ToString('x2') })
    [IO.File]::WriteAllText("$PWD\.env", "STUDYHUB_DB_PASSWORD=$password`nSTUDYHUB_PORT=8090`n")
    # Un téléchargement raté n'empêche pas de démarrer.
    & "$PSScriptRoot\modeles.ps1"
}

if ($ConfigurationSeule) { exit 0 }

Write-Host "Démarrage de StudyHub. Le premier lancement télécharge les composants et peut prendre plusieurs minutes."
docker compose up -d --build --wait
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage "Le démarrage a échoué. Copie le texte ci-dessus pour obtenir de l'aide."
}

$port = '8090'
if ((Get-Content .env -Raw) -match '(?m)^STUDYHUB_PORT=(\d+)') { $port = $Matches[1] }
Write-Host "StudyHub est prêt : http://localhost:$port" -ForegroundColor Green
Start-Process "http://localhost:$port"
