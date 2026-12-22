param(
  [switch]$SkipBuild,
  [switch]$AutoTest,
  [switch]$WeAutoTest
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot
try {
  if (-not $SkipBuild) {
    Write-Host "[D0] Building frontend (npm run build)..."
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed ($LASTEXITCODE)" }

    Write-Host "[D0] Building Rust binary (debug, custom-protocol)..."
    cargo build --manifest-path src-tauri/Cargo.toml --bin orbitstart --features custom-protocol
    if ($LASTEXITCODE -ne 0) { throw "Cargo build failed ($LASTEXITCODE)" }
  }

  $Exe = Join-Path $RepoRoot "src-tauri\target\debug\orbitstart.exe"
  if (-not (Test-Path $Exe)) {
    throw "Executable not found: $Exe"
  }

  $ArgsList = @("--d0-lab")
  if ($AutoTest -or $WeAutoTest) {
    if ($WeAutoTest) {
      $ArgsList += "--d0-we-autotest"
      $ReportPath = Join-Path $RepoRoot "output\d0-lab\d0-we-autotest.json"
      Write-Host "[D0] Running automated Wallpaper Engine validation..."
    } else {
      $ArgsList += "--d0-autotest"
      $ReportPath = Join-Path $RepoRoot "output\d0-lab\d0-autotest.json"
      Write-Host "[D0] Running automated native feasibility validation..."
    }
    $proc = Start-Process -FilePath $Exe -ArgumentList $ArgsList -WorkingDirectory $RepoRoot -PassThru
    if (-not $proc.WaitForExit(150000)) {
      Write-Host "[D0] Validation timed out after 150s, stopping process $($proc.Id)..."
      Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
      throw "D0 validation timed out"
    }
    Write-Host "[D0] Process exited with code $($proc.ExitCode)"
    if (Test-Path $ReportPath) {
      Write-Host "[D0] Report written to $ReportPath"
      Get-Content $ReportPath -Raw
    } else {
      throw "Expected validation report not found: $ReportPath"
    }
  } else {
    Write-Host "[D0] Launching interactive D0 lab..."
    Start-Process -FilePath $Exe -ArgumentList $ArgsList -WorkingDirectory $RepoRoot
  }
} finally {
  Pop-Location
}
