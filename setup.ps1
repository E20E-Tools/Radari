# Tech Radar self-hosted: setup wizard for Windows (Docker Desktop). Same steps as setup.sh.
#   .\setup.ps1                     asks for the site address and the database password
#   .\setup.ps1 localhost           no questions
#   .\setup.ps1 -Address NAME       changes only the site address of an existing installation
#   RADAR_YES=1 / RADAR_ADDRESS=NAME  no questions (used by deploy/install.ps1)
param(
  [Parameter(Position = 0)][string]$Site = "",
  [string]$Address = ""
)
# Not "Stop": Windows PowerShell 5.1 turns any stderr line of a native program (Docker writes its
# progress there) into a terminating error. Each docker call checks $LASTEXITCODE instead.
$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot

function Fail($msg) { Write-Host "Error: $msg" -ForegroundColor Red; exit 1 }
function New-Secret([int]$bytes) {
  $b = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  -join ($b | ForEach-Object { $_.ToString("x2") })
}
function Get-SiteUrl([string]$a) {
  $a = ($a.ToLower() -replace '^[a-z]+://', '') -replace '/.*$', ''
  if ($a -match '^localhost(:\d+)?$') { return "http://$a" }
  if ($a -match '^\d+\.\d+\.\d+\.\d+$') { return "https://$($a -replace '\.', '-').sslip.io" }
  if ($a -match '^[a-z0-9.-]+\.[a-z0-9-]+$') { return "https://$a" }
  Fail "enter a domain name such as radar.example.com, an IP address or localhost"
}
function Set-EnvValue([string]$key, [string]$value) {
  $lines = @(Get-Content .env)
  if ($lines -match "^$key=") { $lines = $lines -replace "^$key=.*", "$key=$value" } else { $lines += "$key=$value" }
  [System.IO.File]::WriteAllText("$PWD\.env", (($lines -join "`n") + "`n"))
}

$PrivatePattern = '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|[^/:]+\.(localhost|internal|lan|local|home\.arpa|test)(:\d+)?$)'
function Set-PrivateIssuer([string]$a) {
  # A private IP address, or a name under a local-only domain (two.localhost, radar.internal, ...),
  # cannot get a public certificate: use Caddy's own certificate authority.
  $a = ($a.ToLower() -replace '^[a-z]+://', '') -replace '/.*$', ''
  if ($a -match $PrivatePattern) {
    Set-EnvValue "TLS_ISSUER" "internal"
    Write-Host "Private address: certificates come from Caddy's own authority (see docs/en/install.md)."
  }
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Fail "Docker Desktop is not installed: https://docs.docker.com/desktop/" }
docker compose version | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "Docker Compose v2 is required (Docker Desktop includes it)." }

if ($Address) {
  if (-not (Test-Path .env)) { Fail "no .env here: run .\setup.ps1 first" }
  Set-EnvValue "SITE_URL" (Get-SiteUrl $Address)
  Set-PrivateIssuer $Address
  docker compose up -d caddy app
  exit 0
}

# Unattended installs (deploy/install.ps1): RADAR_ADDRESS gives the site address, RADAR_YES=1 asks nothing.
if (-not $Site -and $env:RADAR_ADDRESS) { $Site = $env:RADAR_ADDRESS }
if (-not $Site -and $env:RADAR_YES -eq "1" -and -not (Test-Path .env)) { $Site = "localhost" }

if (-not (Test-Path .env)) {
  $dbpass = ""
  if (-not $Site) {
    $Site = Read-Host "Site address: a domain name, an IP address, or localhost [localhost]"
    if (-not $Site) { $Site = "localhost" }
    $secure = Read-Host "Database password (Enter = generate one)" -AsSecureString
    $dbpass = [System.Net.NetworkCredential]::new("", $secure).Password
  }
  if (-not $dbpass) { $dbpass = New-Secret 24 }
  if ($dbpass -notmatch '^[A-Za-z0-9._~-]{12,}$') { Fail "the database password needs 12 or more letters, digits or . _ ~ -" }
  $url = Get-SiteUrl $Site
  $text = (Get-Content selfhost.env.example -Raw) -replace "`r", ""
  $text = $text -replace '(?m)^SITE_URL=.*', "SITE_URL=$url"
  $text = $text -replace '(?m)^APP_SECRET=.*', "APP_SECRET=$(New-Secret 32)"
  $text = $text -replace '(?m)^DB_OWNER_PASSWORD=.*', "DB_OWNER_PASSWORD=$dbpass"
  $text = $text -replace '(?m)^DB_APP_PASSWORD=.*', "DB_APP_PASSWORD=$(New-Secret 24)"
  if ((($Site.ToLower() -replace '^[a-z]+://', '') -replace '/.*$', '') -match $PrivatePattern) {
    # A private address or local-only name cannot get a public certificate: use Caddy's own authority.
    $text += "TLS_ISSUER=internal`n"
    Write-Host "Private address: certificates come from Caddy's own authority (see docs/en/install.md)."
  }
  [System.IO.File]::WriteAllText("$PWD\.env", $text)
  Write-Host "Wrote .env for $url. Keep a copy of .env somewhere safe: it holds the keys of this installation."
} else {
  Write-Host "Using the existing .env (secrets kept)."
  if ($Site) { Set-EnvValue "SITE_URL" (Get-SiteUrl $Site); Set-PrivateIssuer $Site }
}

$build = (Get-Content .env) -match '^RADAR_BUILD=1'
if (-not $build) {
  docker compose pull --quiet app 2>$null
  if ($LASTEXITCODE -ne 0) {
    Write-Host "The image could not be downloaded; building it from this folder (a few minutes)."
    Set-EnvValue "RADAR_BUILD" "1"
    $build = $true
  }
}
# The commit a local build comes from: shown as the deployment in Settings > System health.
$env:GIT_COMMIT_SHA = (git rev-parse HEAD 2>$null)
if ($build) { docker compose build app; if ($LASTEXITCODE -ne 0) { Fail "building the image failed" } }
New-Item -ItemType Directory -Force offsite-folder | Out-Null
docker compose up -d
if ($LASTEXITCODE -ne 0) { Fail "starting the services failed: docker compose logs" }

Write-Host "Waiting for Tech Radar to start..."
$probe = "fetch('http://127.0.0.1:3000/_selfhost/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
$started = $false
for ($i = 0; $i -lt 90; $i++) {
  docker compose exec -T app node -e $probe 2>$null
  if ($LASTEXITCODE -eq 0) { $started = $true; break }
  # A start-up error makes the container restart over and over: show why instead of waiting.
  $restarts = [int](docker inspect -f '{{.RestartCount}}' (docker compose ps -q app) 2>$null)
  if ($restarts -ge 3) { break }
  Start-Sleep -Seconds 2
}
if (-not $started) {
  docker compose logs --tail 15 app
  Fail "Tech Radar did not start (the lines above say why). Full log: docker compose logs app"
}
Write-Host ""
docker compose exec -T app node selfhost/scripts/setup-code.mjs
Write-Host ""
Write-Host "Mail, AI keys, off-server backup copies and the site address are set later in"
Write-Host "Server administration (/server-admin). Backups run every night."
