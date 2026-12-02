@echo off
cd /d "%~dp0"
set LOG=neon-diag.log
echo === %date% %time% === > %LOG%
echo ### neon orgs list >> %LOG%
call neon orgs list >> %LOG% 2>&1
echo ### neon projects list org >> %LOG%
call neon projects list --org-id org-hidden-violet-31480844 >> %LOG% 2>&1
echo ### neon projects list >> %LOG%
call neon projects list >> %LOG% 2>&1
echo ### neon projects get >> %LOG%
call neon projects get sparkling-haze-70927408 >> %LOG% 2>&1
echo === FIN === >> %LOG%
exit
