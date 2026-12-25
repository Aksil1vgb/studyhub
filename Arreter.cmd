@echo off
rem Arrete StudyHub. Les donnees sont conservees.
cd /d "%~dp0"
docker compose stop
pause
