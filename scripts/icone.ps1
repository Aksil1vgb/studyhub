# Pose l'icône StudyHub sur le bureau et dans le menu Démarrer. Relancer ce script la remplace.
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
try {
    $shell = New-Object -ComObject WScript.Shell
    foreach ($folder in 'Desktop', 'Programs') {
        $path = Join-Path $shell.SpecialFolders.Item($folder) 'StudyHub.lnk'
        $link = $shell.CreateShortcut($path)
        $link.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
        $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\ouvrir.ps1`""
        $link.WorkingDirectory = $project
        $link.IconLocation = "$project\windows\main\studyhub.ico"
        $link.Description = 'Démarre StudyHub'
        $link.Save()
        Write-Host "Icône posée : $path" -ForegroundColor Green
    }
} catch {
    Write-Host "L'icône n'a pas pu être posée : $_" -ForegroundColor Red
    exit 1
}
