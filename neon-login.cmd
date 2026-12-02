@echo off
cd /d "%~dp0"
rem Profil Neon dedie au projet : ton profil par defaut (arphan.bodian@data-beez.com) n est pas touche.
set NEON_PROFILE=laabb
set LOG=neon-diag.log
echo === %date% %time% === > %LOG%
echo.
echo Connexion Neon : choisis le compte qui possede le projet sparkling-haze-70927408 dans le navigateur.
call neon login
echo ### neon login exit %errorlevel% >> %LOG%
echo ### neon me >> %LOG%
call neon me >> %LOG% 2>&1
echo ### neon deploy >> %LOG%
call neon deploy >> %LOG% 2>&1
echo exit %errorlevel% >> %LOG%
echo ### neon env pull >> %LOG%
call neon env pull >> %LOG% 2>&1
echo exit %errorlevel% >> %LOG%
echo ### neon neon-auth status >> %LOG%
call neon neon-auth status >> %LOG% 2>&1
echo ### neon config status >> %LOG%
call neon config status >> %LOG% 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0neon-diag.ps1"
start "Laabb Saladier serveur" /min cmd /c "npm start > server.log 2>&1"
timeout /t 12 /nobreak > nul
echo ### verify >> %LOG%
call npm run verify:neon >> %LOG% 2>&1
echo exit %errorlevel% >> %LOG%
echo === FIN === >> %LOG%
echo Termine. Tu peux fermer cette fenetre.
pause
