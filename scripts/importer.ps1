# Importe un dossier de cours dans StudyHub, en suivant un plan du dossier « import ».
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

function Stop-WithMessage($message) {
    Write-Host $message -ForegroundColor Red
    exit 1
}

$plan = Get-ChildItem import -Filter *.json -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $plan) { Stop-WithMessage "Aucun plan d'import dans le dossier « import »." }

$folder = [Environment]::ExpandEnvironmentVariables((Get-Content $plan.FullName -Raw -Encoding UTF8 | ConvertFrom-Json).dossier)
if (-not (Test-Path -LiteralPath $folder)) { Stop-WithMessage "Le dossier de cours est introuvable : $folder" }

cmd /c "docker info >nul 2>&1"
if ($LASTEXITCODE -ne 0) { Stop-WithMessage "Docker Desktop n'est pas démarré. Lance d'abord Demarrer.cmd." }
cmd /c "docker network inspect studyhub_default >nul 2>&1"
if ($LASTEXITCODE -ne 0) { Stop-WithMessage "StudyHub n'est pas démarré. Lance d'abord Demarrer.cmd." }

# Les cours et le plan sont montés en lecture seule : l'import ne peut pas les modifier.
docker run --rm -it --network studyhub_default `
    --mount "type=bind,source=$folder,target=/cours,readonly" `
    --mount "type=bind,source=$($plan.FullName),target=/plan.json,readonly" `
    --mount "type=bind,source=$PSScriptRoot\importer.mjs,target=/importer.mjs,readonly" `
    node:24-alpine node /importer.mjs /plan.json /cours http://frontend:8080
exit $LASTEXITCODE
