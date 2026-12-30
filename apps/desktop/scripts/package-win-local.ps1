# Build the Windows x64 installer on a Windows machine, without CI.
#
# Usage (PowerShell, from the repository root, on Windows with Node 24.22.3,
# pnpm 11.28.5, Python 3.12 and git on PATH):
#
#   ./apps/desktop/scripts/package-win-local.ps1
#   ./apps/desktop/scripts/package-win-local.ps1 -BuildVersion 0.3.0-rc.1.vos.03
#
# The build version defaults to ictrek.app/VERSION. Output lands under
# apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/.
# Mirrors .github/workflows/vos-desktop.yml minus the runner setup.
param(
  [string]$BuildVersion = ""
)

$ErrorActionPreference = "Stop"

if (-not $BuildVersion) {
  $BuildVersion = (Get-Content "ictrek.app/VERSION" -Raw).Trim()
}
if ($BuildVersion -notmatch '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?\.vos\.[0-9]{2,}$') {
  throw "invalid VOS version $BuildVersion"
}''
$upstream = (Get-Content "package.json" -Raw | ConvertFrom-Json).version
if ($BuildVersion -ne "$upstream.vos." + $BuildVersion.Split(".vos.")[-1]) {
  throw "VOS version $BuildVersion must follow upstream $upstream"
}

git rev-parse --is-inside-work-tree *> $null
if ($LASTEXITCODE -ne 0) { throw "run this script from the repository root" }

$revision = (Get-Content "scripts/miniskydive/revision" -Raw).Trim()
$miniSource = Join-Path $env:TEMP "MiniSkydive-$revision"
if (-not (Test-Path $miniSource)) {
  git clone --depth 1 https://github.com/MiG-NJU/MiniSkydive.git $miniSource
  git -C $miniSource fetch --depth 1 origin $revision
  git -C $miniSource checkout $revision
}

Set-Content -Path "apps/desktop/.env.windows" -Value "DSH_DESKTOP_APP_ID=com.ictrek.viviharness" -NoNewline

pnpm install --frozen-lockfile --child-concurrency=1 --network-concurrency=8 --package-import-method=copy
if ($LASTEXITCODE -ne 0) { throw "pnpm install failed" }

$env:MINI_REV = $revision
$freefallRevision = (Get-Content "scripts/miniskydive/freefall-revision" -Raw).Trim()
$freefallSource = Join-Path $env:TEMP "Freefall-$freefallRevision"
if (-not (Test-Path $freefallSource)) {
  git clone --no-checkout --depth 1 https://github.com/walidboulanouar/freefall.git $freefallSource
  git -C $freefallSource fetch --depth 1 origin $freefallRevision
  git -C $freefallSource checkout --detach $freefallRevision
}
if ((git -C $freefallSource rev-parse HEAD) -ne $freefallRevision) { throw "Freefall revision mismatch" }
python scripts/miniskydive/build.py $miniSource $freefallSource
if ($LASTEXITCODE -ne 0) { throw "MiniSkydive freeze failed" }

$env:DSH_DESKTOP_FLAVOR = "vos"
pnpm --filter "@deepseek-ai/dsh-desktop" run package:win:x64:unsigned -- --build-version $BuildVersion
if ($LASTEXITCODE -ne 0) { throw "packaging failed" }

Write-Host ""
Write-Host "Installer: apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/ViviHarness-$BuildVersion-win-x64-unsigned.exe"
