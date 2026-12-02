# Installation Neon + vérification de bout en bout de Laabb Saladier.
# Lancé par neon-setup.cmd (double-clic). Tout est aussi écrit dans neon-setup.log.
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot
$log = Join-Path $PSScriptRoot 'neon-setup.log'
"=== $(Get-Date -Format s) ===" | Out-File $log -Encoding utf8

function Step([string]$title, [scriptblock]$cmd) {
  "`n### $title" | Tee-Object -FilePath $log -Append | Out-Host
  & $cmd 2>&1 | ForEach-Object { "$_" } | Tee-Object -FilePath $log -Append | Out-Host
  "-> code de sortie : $LASTEXITCODE" | Tee-Object -FilePath $log -Append | Out-Host
  return $LASTEXITCODE
}

Step 'Versions' { node -v; npm -v } | Out-Null

# 1. CLI Neon
$r = Step 'npm i -g neon@latest' { npm i -g neon@latest }
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') + ';' + "$env:APPDATA\npm"
if ($r -eq 0 -and (Get-Command neon -ErrorAction SilentlyContinue)) { $global:NEON = @('neon') } else { $global:NEON = @('npx','-y','neon@latest') }
function Neon { $exe = $global:NEON[0]; $pre = @($global:NEON | Select-Object -Skip 1); & $exe @pre @args }
"CLI utilisée : $($global:NEON -join ' ')" | Tee-Object -FilePath $log -Append | Out-Host

# Connexion (ouvre le navigateur si besoin)
$me = Step 'neon me' { Neon me }
if ($me -ne 0) {
  "`n### neon login (termine la connexion dans le navigateur qui vient de s'ouvrir)" | Tee-Object -FilePath $log -Append | Out-Host
  Neon login
  "-> code de sortie : $LASTEXITCODE" | Tee-Object -FilePath $log -Append | Out-Host
  Step 'neon me (après connexion)' { Neon me } | Out-Null
}

# 2. init (déjà fait : neon.ts existe) puis 3. deploy
if (-not (Test-Path neon.ts)) {
  Step 'neon init' { Neon init -y --org-id org-hidden-violet-31480844 --project-id sparkling-haze-70927408 --branch production --services postgres,auth,object-storage } | Out-Null
} else { "`n### neon init : déjà fait (neon.ts présent)" | Tee-Object -FilePath $log -Append | Out-Host }
Step 'neon config plan' { Neon config plan } | Out-Null
Step 'neon deploy' { Neon deploy } | Out-Null
"`n### Variables présentes dans .env (valeurs masquées)" | Tee-Object -FilePath $log -Append | Out-Host
Get-Content .env | Where-Object { $_ -match '^[A-Z_]+=' } | ForEach-Object { ($_ -split '=')[0] + '=***' } | Tee-Object -FilePath $log -Append | Out-Host

# 5. Build + démarrage + vérification
Step 'npm install' { npm install } | Out-Null
Step 'npm run build' { npm run build } | Out-Null
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'server[\\/]+src[\\/]+index\.js|src[\\/]index\.js' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
$srvLog = Join-Path $PSScriptRoot 'server.log'
Start-Process cmd -ArgumentList '/c', "npm start > `"$srvLog`" 2>&1" -WorkingDirectory $PSScriptRoot -WindowStyle Minimized
$ok = $false
for ($i = 0; $i -lt 40 -and -not $ok; $i++) {
  Start-Sleep -Seconds 1
  try { $h = Invoke-RestMethod http://localhost:3001/api/health; $ok = $true } catch {}
}
"`n### Démarrage du serveur" | Tee-Object -FilePath $log -Append | Out-Host
Get-Content $srvLog | Tee-Object -FilePath $log -Append | Out-Host
"/api/health : $($h | ConvertTo-Json -Compress)" | Tee-Object -FilePath $log -Append | Out-Host
Step 'npm run verify:neon' { npm run verify:neon } | Out-Null
"`n=== FIN === Le serveur tourne : http://localhost:3001" | Tee-Object -FilePath $log -Append | Out-Host
