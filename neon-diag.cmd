@echo off
cd /d "%~dp0"
set LOG=neon-diag.log
echo === %date% %time% === > %LOG%
echo ### neon me >> %LOG%
call neon me >> %LOG% 2>&1
echo ### neon config status >> %LOG%
call neon config status >> %LOG% 2>&1
echo ### neon deploy >> %LOG%
call neon deploy >> %LOG% 2>&1
echo exit %errorlevel% >> %LOG%
echo ### neon env pull >> %LOG%
call neon env pull >> %LOG% 2>&1
echo exit %errorlevel% >> %LOG%
echo ### neon neon-auth status >> %LOG%
call neon neon-auth status >> %LOG% 2>&1
echo ### fichiers env >> %LOG%
dir /b .env* >> %LOG% 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0neon-diag.ps1"
start "Laabb Saladier serveur" /min cmd /c "npm start > server.log 2>&1"
timeout /t 12 /nobreak > nul
echo ### verify >> %LOG%
call npm run verify:neon >> %LOG% 2>&1
echo exit %errorlevel% >> %LOG%
echo === FIN === >> %LOG%
echo Termine. Tu peux fermer cette fenetre.
pause
