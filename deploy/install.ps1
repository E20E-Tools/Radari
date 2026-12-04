# Tech Radar installer for Windows (Docker Desktop): checks and installs what is needed, asks only
# the site address, installs Tech Radar, and on a later run finds the installation and updates it.
#
#   irm https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.ps1 | iex
#
# With options (in PowerShell):
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.ps1))) -Yes
#
#   -Dir D        the installation folder (default: $HOME\tech-radar)
#   -Address A    the site address (empty: this computer only, http://localhost)
#   -Version V    a release such as 0.1.10 (default: the newest)
#   -From F       install from a downloaded copy of this repository instead of downloading it
#   -Yes          no questions
#   -Check        show what would happen, change nothing
#   -Uninstall    remove Tech Radar; its data stays, so installing again picks it up
#   -Purge        with -Uninstall: delete the data too (the backups are copied out first)
#
# The same answers as environment variables: RADAR_DIR, RADAR_ADDRESS, RADAR_VERSION,
# RADAR_FROM, RADAR_YES=1 (for irm | iex, which takes no options).
param(
  [string]$Dir = $(if ($env:RADAR_DIR) { $env:RADAR_DIR } else { Join-Path $HOME 'tech-radar' }),
  [string]$Address = $env:RADAR_ADDRESS,
  [string]$Version = $env:RADAR_VERSION,
  [string]$From = $env:RADAR_FROM,
  [switch]$Yes = ($env:RADAR_YES -eq '1'),
  [switch]$Check,
  [switch]$Uninstall,
  [switch]$Purge
)
# Not "Stop": Windows PowerShell 5.1 turns any stderr line of a native program (Docker writes its
# progress there) into a terminating error. Each docker call checks $LASTEXITCODE instead.
# Docker Compose reads RADAR_VERSION from the environment before .env: it must not reach setup.ps1.
Remove-Item Env:RADAR_VERSION -ErrorAction SilentlyContinue
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue' # Invoke-WebRequest is much faster without the bar
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$Repo = 'E20E-Tools/tech-radar-selfhost'

function Title([string]$t) { Write-Host ""; Write-Host "== $t" -ForegroundColor Cyan }
function Say([string]$t) { Write-Host "  $t" }
function Ok([string]$t) { Write-Host "  + $t" -ForegroundColor Green }
function Warn([string]$t) { Write-Host "  ! $t" -ForegroundColor Yellow }
function Fail([string]$t) { Write-Host ""; Write-Host "x $t" -ForegroundColor Red; exit 1 }
function Confirm([string]$q) {
  if ($Yes) { return $true }
  $a = Read-Host "  $q [Y/n]"
  return -not ($a -match '^[nN]')
}
function Run([scriptblock]$b, [string]$what) {
  if ($Check) { Say "would: $what" } else { & $b }
}
function Compose { docker compose @args; if ($LASTEXITCODE -ne 0) { Fail "docker compose $args failed" } }

if ($Purge -and -not $Uninstall) { Fail "-Purge goes with -Uninstall." }
Write-Host "Tech Radar installer (Windows)" -ForegroundColor Green
if ($Check) { Say "Check mode: nothing will be changed." }

# ---------------------------------------------------------------- the release
if ($From) {
  $From = (Resolve-Path $From).Path
  $chart = Join-Path $From 'deploy/helm/tech-radar/Chart.yaml'
  if (-not (Test-Path $chart)) { Fail "-From $From is not a copy of Tech Radar self-host." }
  $Version = ((Select-String -Path $chart -Pattern '^version:\s*(.+)$').Matches[0].Groups[1].Value).Trim()
  Say "Tech Radar $Version from $From"
} else {
  if (-not $Version) {
    # The newest published release, pre-releases included (releases/latest skips those: 0.1.x).
    try { $Version = @(Invoke-RestMethod "https://api.github.com/repos/$Repo/releases?per_page=1" -TimeoutSec 20)[0].tag_name }
    catch { }
    if (-not $Version) { Fail "Could not read the newest release from GitHub: give one with -Version 0.1.10." }
  }
  $Version = $Version -replace '^v', ''
  Say "Tech Radar $Version"
}

# ---------------------------------------------------------------- 1. Docker Desktop
Title "1. Docker Desktop"
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  if ($Uninstall) { Fail "Docker is not installed: there is nothing to remove." }
  if ($Check) { Say "would install Docker Desktop (winget), then ask you to start it" }
  elseif ((Get-Command winget -ErrorAction SilentlyContinue) -and (Confirm "Docker Desktop is missing. Install it now (winget; Windows asks for administrator rights)?")) {
    winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements
    Fail "Docker Desktop is installed. Start it (and sign out and in, or restart, if Windows asks), then run this installer again."
  } else {
    Fail "Install Docker Desktop first: https://docs.docker.com/desktop/setup/install/windows-install/ , then run this again."
  }
} else { Ok "docker found" }
if (-not $Check) {
  docker info *> $null
  if ($LASTEXITCODE -ne 0) {
    $exe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    if (Test-Path $exe) { Say "Starting Docker Desktop..."; Start-Process $exe }
    for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Seconds 5; docker info *> $null; if ($LASTEXITCODE -eq 0) { break } }
    if ($LASTEXITCODE -ne 0) { Fail "Docker is not running: start Docker Desktop, then run this again." }
  }
  Ok "Docker is running"
  docker compose version *> $null
  if ($LASTEXITCODE -ne 0) { Fail "Docker Compose v2 is required: update Docker Desktop." }
}

$envFile = Join-Path $Dir '.env'
$installed = Test-Path $envFile

# ---------------------------------------------------------------- remove
if ($Uninstall) {
  if (-not $installed) { Fail "No Tech Radar installation in $Dir (another folder: -Dir)." }
  Title "Remove Tech Radar"
  $keep = "$Dir-backups-$(Get-Date -Format 'yyyyMMdd-HHmm')"
  if ($Purge) {
    Say "- the containers, and the data: database, uploaded files, the folder $Dir"
    Say "- a last backup is taken and every backup is copied to $keep first"
    if (-not $Check -and -not $Yes) {
      if ((Read-Host "  The data is deleted for good. Type delete to go on") -ne 'delete') { Fail "Stopped: nothing was removed." }
    }
  } else {
    Say "- the containers; kept: the data and the backups (Docker volumes) and $Dir"
    if (-not (Confirm "Remove it?")) { Fail "Stopped: nothing was removed." }
  }
  Push-Location $Dir
  try {
    if ($Purge) {
      Run { docker compose exec -T backup sh /opt/backup.sh once backup; if ($LASTEXITCODE -ne 0) { Warn "No last backup (the backup service is not running): the existing ones are kept." } } 'a last backup'
      # The backups live in a Docker volume: copy them out before it is deleted.
      # A one-off container, so this works after a plain -Uninstall too.
      Run { New-Item -ItemType Directory -Force $keep | Out-Null; docker compose run --rm --no-deps -T --entrypoint sh -v "${keep}:/out" backup -c 'cp -a /backups/. /out/'; if ($LASTEXITCODE -ne 0) { Fail "The backups could not be copied to ${keep}: nothing was removed." } } "copy the backups to $keep"
      Run { Compose down -v --remove-orphans } 'docker compose down -v'
    } else {
      Run { Compose down --remove-orphans } 'docker compose down'
    }
  } finally { Pop-Location }
  if ($Purge) {
    Run { Remove-Item -Recurse -Force $Dir } "delete $Dir"
    if (-not $Check) { Ok "Tech Radar and its data are removed. The backups are in $keep." }
  } elseif (-not $Check) { Ok "Tech Radar is removed; its data stays (run this again to install it with the same data)." }
  exit 0
}

# ---------------------------------------------------------------- the files of the release
function Get-Release([string]$into) {
  if ($From) { Copy-Item -Recurse -Force (Join-Path $From '*') $into }
  else {
    $zip = Join-Path ([IO.Path]::GetTempPath()) "tech-radar-$Version.zip"
    $tmp = Join-Path ([IO.Path]::GetTempPath()) "tech-radar-$Version"
    try { Invoke-WebRequest "https://github.com/$Repo/archive/refs/tags/$Version.zip" -OutFile $zip }
    catch { Fail "Could not download Tech Radar $Version from GitHub." }
    if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
    Expand-Archive $zip -DestinationPath $tmp
    # The archive holds one folder (tech-radar-selfhost-<version>): its content is the release.
    $root = Get-ChildItem $tmp -Directory | Select-Object -First 1
    Copy-Item -Recurse -Force (Join-Path $root.FullName '*') $into
    Remove-Item -Recurse -Force $tmp, $zip
  }
}
function Set-InstalledVersion {
  # setup.ps1 keeps an existing .env: name the new release in it so the right image is used.
  $lines = @(Get-Content $envFile)
  if ($lines -match '^RADAR_VERSION=') { $lines = $lines -replace '^RADAR_VERSION=.*', "RADAR_VERSION=$Version" }
  else { $lines += "RADAR_VERSION=$Version" }
  [IO.File]::WriteAllText($envFile, (($lines -join "`n") + "`n"))
}
function Start-Setup {
  # The wizard reads these: no questions with -Yes, and the address given here.
  $env:RADAR_YES = $(if ($Yes) { '1' } else { '0' })
  $env:RADAR_ADDRESS = $Address
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Dir 'setup.ps1')
  if ($LASTEXITCODE -ne 0) { Fail "The setup did not finish (see above)." }
}

# ---------------------------------------------------------------- update
if ($installed) {
  $current = ''
  $line = Select-String -Path $envFile -Pattern '^RADAR_VERSION=([0-9.]+)\s*$' | Select-Object -Last 1
  if ($line) { $current = $line.Matches[0].Groups[1].Value }
  Title "2. Tech Radar is installed in ${Dir}: updating it"
  if ($current -eq $Version) { Ok "Already on ${Version}: nothing to do."; exit 0 }
  Say "Installed: $(if ($current) { $current } else { 'unknown' }), new: $Version (your settings are kept; a backup is taken first)"
  if (-not (Confirm "Update to ${Version}?")) { Fail "Stopped." }
  if ($Check) { Say "would: take a backup, put the $Version files in $Dir (keeping .env), start it"; exit 0 }
  Push-Location $Dir
  try {
    docker compose exec -T backup sh /opt/backup.sh once pre-update
    if ($LASTEXITCODE -ne 0) { if (-not (Confirm "No backup could be taken. Update anyway?")) { Fail "Stopped." } }
  } finally { Pop-Location }
  # The new files over the old ones; .env (the secrets) stays as it is.
  Get-Release $Dir
  Set-InstalledVersion
  $Address = '' # an update keeps the site address
  Start-Setup
  Ok "Tech Radar $Version is running."
  exit 0
}

# ---------------------------------------------------------------- new installation
Title "2. New installation in $Dir"
if ((Test-Path $Dir) -and (Get-ChildItem $Dir -Force | Select-Object -First 1)) { Fail "$Dir exists and is not empty: choose another folder with -Dir." }
if (-not $Address -and -not $Yes) {
  Say "The site's address: a domain name pointing to this computer, or empty to use it on this computer only."
  $Address = Read-Host "  Address []"
}
if (-not $Address) { $Address = 'localhost' }
if (-not $From -and [version]$Version -lt [version]'0.1.10') { Fail "Tech Radar $Version is older than this installer (0.1.10 or newer): give a newer -Version, or install $Version by hand (docs/en/install.md)." }
if ($Check) { Say "would: download Tech Radar $Version to $Dir, run its setup and start it"; exit 0 }
New-Item -ItemType Directory -Force $Dir | Out-Null
Say "Downloading Tech Radar $Version to $Dir"
Get-Release $Dir
Start-Setup
Say "Run this installer again later to update Tech Radar."
