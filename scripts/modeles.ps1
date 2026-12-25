# Propose un modèle d'IA locale et télécharge celui qui est choisi. Rien n'est téléchargé sans réponse.
# Mêmes choix que modeles.sh : change les deux ensemble.
$ErrorActionPreference = 'Stop'
$search = 'qwen3-embedding:0.6b'
$later = "Pour choisir un modèle plus tard, double-clique sur Modeles.cmd."

function Read-Answer($question) {
    $answer = "$(Read-Host $question)".Trim()
    # Sans clavier, par exemple dans un script, on ne pose pas la question sans fin.
    if ($answer -eq '' -and [Console]::IsInputRedirected) { return '0' }
    return $answer
}

function Find-Ollama {
    $command = Get-Command ollama -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    # Ollama vient d'être installé : cette fenêtre ne connaît pas encore son emplacement.
    $path = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
    if (Test-Path $path) { return $path }
}

function Test-Model($name) {
    cmd /c "`"$ollama`" show $name >nul 2>&1"
    return $LASTEXITCODE -eq 0
}

Write-Host "`nIA locale" -ForegroundColor Cyan
Write-Host "L'assistant, les synthèses et les QCM ont besoin d'un modèle d'IA, qui tourne sur ton ordinateur avec Ollama."
Write-Host "Le reste de StudyHub fonctionne sans."

while (-not ($ollama = Find-Ollama)) {
    Write-Host "`nOllama n'est pas installé. Installe-le depuis https://ollama.com/download"
    if ((Read-Answer "Appuie sur Entrée quand c'est fait, ou tape 0 pour continuer sans IA") -eq '0') { Write-Host $later; exit 0 }
}
while ($true) {
    cmd /c "`"$ollama`" list >nul 2>&1"
    if ($LASTEXITCODE -eq 0) { break }
    Write-Host "`nOllama est installé mais ne répond pas. Ouvre-le depuis le menu Démarrer."
    if ((Read-Answer "Appuie sur Entrée quand c'est fait, ou tape 0 pour continuer sans IA") -eq '0') { Write-Host $later; exit 0 }
}

$advised = '2'
if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
    $memory = "$(cmd /c "nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>nul" | Select-Object -First 1)".Trim()
    if ($memory -match '^\d+$') {
        Write-Host "`nCarte graphique NVIDIA trouvée, avec $([math]::Round([int]$memory / 1024)) Go de mémoire."
        if ([int]$memory -lt 7500) { $advised = '1' }
    }
}

$models = [ordered]@{
    '1' = @('qwen3.5:4b', '3,3 Go', "carte de 6 Go. Le plus léger, à prendre aussi sans carte graphique. Moins juste dans nos essais")
    '2' = @('qwen3:8b', '5,2 Go', "carte de 8 Go. Le plus essayé avec StudyHub")
    '3' = @('qwen3:14b', '9,3 Go', "carte de 12 Go ou plus. Pas essayé avec StudyHub")
}
Write-Host "`nQuel modèle veux-tu ? La taille est celle du téléchargement, la mémoire celle de la carte graphique."
foreach ($key in $models.Keys) {
    $name, $size, $about = $models[$key]
    $marks = @()
    if ($key -eq $advised) { $marks += 'conseillé' }
    if (Test-Model $name) { $marks += 'déjà installé' }
    $mark = if ($marks) { " [$($marks -join ', ')]" }
    Write-Host ("  {0}. {1,-11} {2}, {3}.{4}" -f $key, $name, $size, $about, $mark)
}
Write-Host "  0. Aucun      StudyHub sans IA locale."
Write-Host "Avec un modèle, StudyHub télécharge aussi $search (0,6 Go), qui cherche dans tes documents."

do { $choice = Read-Answer "Ton choix (0, 1, 2 ou 3)" } until ($choice -eq '0' -or $models.Contains($choice))
if ($choice -eq '0') { Write-Host "Aucun modèle téléchargé. $later"; exit 0 }

foreach ($name in $models[$choice][0], $search) {
    & $ollama pull $name
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Le téléchargement de $name a échoué. Vérifie ta connexion et la place sur le disque. $later" -ForegroundColor Red
        exit 1
    }
}
Write-Host "Le modèle $($models[$choice][0]) est installé." -ForegroundColor Green
Write-Host "Si tu en as plusieurs, choisis celui par défaut dans Paramètres > Modèles d'IA."
