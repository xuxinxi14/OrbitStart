param(
  [switch]$SkipBuild,
  [switch]$AutoTest
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot
try {
  if (-not $SkipBuild) {
    Write-Host "[D1] Building frontend (npm run build)..."
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed ($LASTEXITCODE)" }

    Write-Host "[D1] Building Rust binary (debug, custom-protocol)..."
    cargo build --manifest-path src-tauri/Cargo.toml --bin orbitstart --features custom-protocol
    if ($LASTEXITCODE -ne 0) { throw "Cargo build failed ($LASTEXITCODE)" }
  }

  $Exe = Join-Path $RepoRoot "src-tauri\target\debug\orbitstart.exe"
  if (-not (Test-Path $Exe)) {
    throw "Executable not found: $Exe"
  }

  $ArgsList = @("--file-desktop")
  if ($AutoTest) {
    $ArgsList += "--d1-autotest"
    $ReportPath = Join-Path $RepoRoot "output\d1-autotest\d1-autotest.json"
    Write-Host "[D1] Running automated D1 file-desktop + per-desktop wallpaper validation..."
    $proc = Start-Process -FilePath $Exe -ArgumentList $ArgsList -WorkingDirectory $RepoRoot -PassThru
    if (-not $proc.WaitForExit(180000)) {
      Write-Host "[D1] Validation timed out after 180s, stopping process $($proc.Id)..."
      Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
      throw "D1 validation timed out"
    }
    Write-Host "[D1] Process exited with code $($proc.ExitCode)"
    if (Test-Path $ReportPath) {
      Write-Host "[D1] Report written to $ReportPath"
      Get-Content $ReportPath -Raw
    } else {
      throw "Expected validation report not found: $ReportPath"
    }
  } else {
    Write-Host "[D1] Launching OrbitStart File Desktop..."
    Start-Process -FilePath $Exe -ArgumentList $ArgsList -WorkingDirectory $RepoRoot
  }
} finally {
  Pop-Location
}
