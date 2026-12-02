@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0neon-setup.ps1"
echo.
echo Termine. Tu peux fermer cette fenetre.
pause
