# Haven Desk ops CLI for Windows - one command to run, stop, inspect, and
# diagnose the stack. PowerShell 5.1+ (works in Windows PowerShell and pwsh 7).
#
#   .\haven.ps1 setup    one-time: install the prerequisites (Docker Desktop + Ollama app)
#   .\haven.ps1 up       start everything: native Ollama + models + containers
#   .\haven.ps1 down     stop the containers (native Ollama keeps running)
#   .\haven.ps1 status   one-line state of engine / cockpit / Open WebUI / Docker
#   .\haven.ps1 doctor   full preflight with fix-it commands
#
# Hard rule encoded here (same as the macOS ./haven): Ollama runs NATIVELY on
# the host, never in Docker. On Windows the native app uses your NVIDIA/AMD
# GPU when present and falls back to CPU; containerized Ollama complicates GPU
# access for no benefit.
#
# Windows-specific rule: the QUALITY tier here is gemma4:12b (GGUF). The
# gemma4:12b-mlx tag the macOS docs mention is MLX = Apple Silicon ONLY and
# will not run on Windows.
#
# If scripts are blocked by execution policy, run via:
#   powershell -ExecutionPolicy Bypass -File .\haven.ps1 doctor
# (or use the haven.cmd wrapper, which does exactly that.)

[CmdletBinding()]
param(
  [Parameter(Position = 0)]
  [string]$Command = "help"
)

$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

$EngineUrl   = "http://localhost:11434"
$CockpitPort = if ($env:COCKPIT_PORT) { $env:COCKPIT_PORT } else { "4141" }
$OwuiPort    = if ($env:OWUI_PORT)    { $env:OWUI_PORT }    else { "4142" }
$CockpitUrl  = "http://localhost:$CockpitPort"
$OwuiUrl     = "http://localhost:$OwuiPort"
# Guarded: LOCALAPPDATA always exists on Windows, but null-safe init lets the
# script at least parse/run for help on other shells (and in CI).
$OllamaAppExe = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama app.exe" } else { $null }

function Test-OllamaApp {
  return ($OllamaAppExe -and (Test-Path $OllamaAppExe))
}

$script:Fails = 0

function Write-Ok([string]$Msg) {
  Write-Host "  [OK] " -ForegroundColor Green -NoNewline
  Write-Host $Msg
}
function Write-Bad([string]$Msg, [string]$Fix = "") {
  Write-Host "  [XX] " -ForegroundColor Red -NoNewline
  Write-Host $Msg
  if ($Fix) { Write-Host "       -> $Fix" -ForegroundColor DarkGray }
  $script:Fails++
}
function Write-Note([string]$Msg, [string]$Fix = "") {
  Write-Host "  [ !] " -ForegroundColor Yellow -NoNewline
  Write-Host $Msg
  if ($Fix) { Write-Host "       -> $Fix" -ForegroundColor DarkGray }
}
function Write-Say([string]$Msg) {
  Write-Host $Msg -ForegroundColor White
}

function Test-Engine {
  try {
    Invoke-RestMethod -Uri "$EngineUrl/api/tags" -TimeoutSec 3 | Out-Null
    return $true
  } catch { return $false }
}

function Get-EngineModelNames {
  try {
    $tags = Invoke-RestMethod -Uri "$EngineUrl/api/tags" -TimeoutSec 3
    if ($null -eq $tags.models) { return @() }
    return @($tags.models | ForEach-Object { [string]$_.name })
  } catch { return @() }
}

function Test-ModelPulled([string]$Tag) {
  # Tags may resolve as "name" or "name:latest".
  $names = Get-EngineModelNames
  foreach ($n in $names) {
    if ($n -eq $Tag -or $n -eq "${Tag}:latest" -or $n.StartsWith("${Tag}:")) { return $true }
  }
  return $false
}

function Test-DockerInstalled {
  return [bool](Get-Command docker -ErrorAction SilentlyContinue)
}

function Test-DockerUp {
  if (-not (Test-DockerInstalled)) { return $false }
  # Windows PowerShell 5.1 turns native stderr under 2>$null into a terminating
  # NativeCommandError when $ErrorActionPreference is Stop — a stopped Docker
  # Desktop (which writes its connect error to stderr) crashed this very check.
  $ErrorActionPreference = "Continue"
  try { docker info 2>$null | Out-Null } catch { return $false }
  return ($LASTEXITCODE -eq 0)
}

function Get-CockpitHealth {
  try {
    return Invoke-RestMethod -Uri "$CockpitUrl/api/health" -TimeoutSec 3
  } catch { return $null }
}

function Test-Cockpit { return ($null -ne (Get-CockpitHealth)) }

function Test-Owui {
  try {
    $r = Invoke-WebRequest -Uri $OwuiUrl -TimeoutSec 3 -UseBasicParsing
    return ($r.StatusCode -lt 400)
  } catch { return $false }
}

function Get-ComposeConfig {
  # `docker compose config` resolves the compose file client-side (env
  # substitution + normalization to canonical YAML) - no daemon needed. Used
  # by the doctor Privacy checks so they assert on what will ACTUALLY run,
  # not a textual guess. Returns $null on any failure (missing/invalid file,
  # docker CLI erroring, ...); callers degrade to a textual grep.
  # Local EAP: WinPS 5.1 turns native stderr into a terminating error under
  # Stop (the same crash class Test-DockerUp guards against).
  $ErrorActionPreference = "Continue"
  try {
    $out = docker compose config 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $out) { return $null }
    return ($out -join "`n")
  } catch { return $null }
}

function Get-ComposeServiceBlock([string]$Config, [string]$Service) {
  # Extracts one top-level service's block: from just after "  <svc>:" to
  # just before the next 2-space-indented service key or a 0-indent
  # top-level key (networks:/volumes:/...). Depends on service properties
  # always being indented >=4 spaces, which canonical compose config output
  # guarantees.
  $lines = $Config -split "`r?`n"
  $out = New-Object System.Collections.Generic.List[string]
  $found = $false
  $startPattern = "^  " + [regex]::Escape($Service) + ":\s*$"
  foreach ($line in $lines) {
    if (-not $found) {
      if ($line -match $startPattern) { $found = $true }
      continue
    }
    if ($line -match "^\S" -or $line -match "^  [A-Za-z0-9_.-]+:") { break }
    [void]$out.Add($line)
  }
  return ($out -join "`n")
}

function Test-PrivacyResolved([string]$Config) {
  $cockpitBlock = Get-ComposeServiceBlock $Config "cockpit"
  $owuiBlock = Get-ComposeServiceBlock $Config "open-webui"

  if ($cockpitBlock -match '(?m)^\s*NEXT_TELEMETRY_DISABLED:\s*"?1"?\s*$') {
    Write-Ok "Next.js telemetry disabled (resolved compose config)"
  } else {
    Write-Bad "Next.js telemetry not disabled in the resolved cockpit config" "add NEXT_TELEMETRY_DISABLED=1 to the cockpit environment in docker-compose.yml"
  }

  if ($owuiBlock -match '(?im)^\s*ANONYMIZED_TELEMETRY:\s*"?false"?\s*$' -and $owuiBlock -match '(?im)^\s*DO_NOT_TRACK:\s*"?true"?\s*$') {
    Write-Ok "Open WebUI telemetry disabled (resolved compose config)"
  } else {
    Write-Bad "Open WebUI telemetry not fully disabled in the resolved config" "set ANONYMIZED_TELEMETRY=False and DO_NOT_TRACK on the open-webui service in docker-compose.yml"
  }

  $hostIps = @([regex]::Matches($Config, '(?m)^\s*host_ip:\s*(\S+)') | ForEach-Object { $_.Groups[1].Value })
  $badIps = @($hostIps | Where-Object { $_ -ne "127.0.0.1" })
  if ($hostIps.Count -lt 2) {
    Write-Bad "Fewer than 2 published port bindings found in the resolved config ($($hostIps.Count))" 'a port mapping lost its ${HOST_BIND:-127.0.0.1} prefix in docker-compose.yml'
  } elseif ($badIps.Count -eq 0) {
    Write-Ok "Both published ports bind to 127.0.0.1 only (resolved compose config)"
  } else {
    Write-Note "A published port binds beyond 127.0.0.1 ($($badIps -join ' '))" "expected if you opted in via HOST_BIND for LAN sharing - see README's Privacy posture section (enable WEBUI_AUTH first)"
  }
}

function Test-PrivacyTextual([string]$ComposeContent) {
  if ($ComposeContent -and $ComposeContent.Contains("NEXT_TELEMETRY_DISABLED")) {
    Write-Ok "Next.js telemetry disabled in compose (textual check)"
  } else {
    Write-Bad "Next.js telemetry not disabled in compose" "add NEXT_TELEMETRY_DISABLED=1 to the cockpit environment in docker-compose.yml"
  }
  if ($ComposeContent -and $ComposeContent.Contains("ANONYMIZED_TELEMETRY=False") -and $ComposeContent.Contains("DO_NOT_TRACK")) {
    Write-Ok "Open WebUI telemetry disabled in compose (textual check)"
  } else {
    Write-Bad "Open WebUI telemetry not disabled in compose" "set ANONYMIZED_TELEMETRY=False and DO_NOT_TRACK on the open-webui service in docker-compose.yml"
  }
  if ($ComposeContent -and $ComposeContent.Contains('HOST_BIND:-127.0.0.1')) {
    Write-Ok "Web ports bind to this machine only (127.0.0.1) by default (textual check)"
  } else {
    Write-Note "Web ports don't default to loopback-only binding" 'confirm the port mappings in docker-compose.yml use ${HOST_BIND:-127.0.0.1}'
  }
}

function Wait-Dots([int]$Seconds, [scriptblock]$Check, [string]$Label) {
  # Progress line with a dot per second — silence for 90s reads as a hang.
  Write-Host "  $Label" -NoNewline
  for ($i = 0; $i -lt $Seconds; $i++) {
    if (& $Check) { Write-Host " [OK]" -ForegroundColor Green; return $true }
    Write-Host "." -NoNewline
    Start-Sleep -Seconds 1
  }
  Write-Host " [XX]" -ForegroundColor Red
  return $false
}

function Find-DockerDesktopExe {
  $candidates = @()
  if ($env:ProgramFiles)  { $candidates += Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe" }
  if ($env:LOCALAPPDATA)  { $candidates += Join-Path $env:LOCALAPPDATA "Docker\Docker Desktop.exe" }
  foreach ($c in $candidates) {
    if (Test-Path $c) { return $c }
  }
  return $null
}

function Start-DockerDesktop {
  # Docker Desktop 4.37+ ships `docker desktop start` - the dependable path
  # (on some installs launching the GUI app crashes the backend before the
  # daemon is up, while the CLI start succeeds). It blocks until the daemon
  # is ready, so run it hidden in the background to overlap the boot with the
  # engine + model steps. Older installs fall back to launching the exe.
  # Local EAP: WinPS 5.1 turns native stderr into a terminating error under Stop.
  $ErrorActionPreference = "Continue"
  $hasDesktopCli = $false
  try { docker desktop --help *> $null; $hasDesktopCli = ($LASTEXITCODE -eq 0) } catch { }
  if ($hasDesktopCli) {
    Start-Process -FilePath "docker" -ArgumentList "desktop", "start" -WindowStyle Hidden | Out-Null
    return $true
  }
  $exe = Find-DockerDesktopExe
  if ($exe) {
    Start-Process -FilePath $exe | Out-Null
    return $true
  }
  return $false
}

function Invoke-Doctor {
  Write-Say "Haven Desk doctor (Windows)"
  Write-Host ""

  Write-Say "Engine install (native Ollama for Windows - never in Docker)"
  if (Get-Command ollama -ErrorAction SilentlyContinue) {
    Write-Ok "ollama CLI on PATH (model pulls work)"
  } else {
    Write-Bad "Ollama isn't installed (or not on PATH)" "winget install Ollama.Ollama   (or download: https://ollama.com/download/windows)"
  }
  if (Test-OllamaApp) {
    Write-Ok "Ollama app found ($OllamaAppExe)"
  } else {
    Write-Note "Ollama tray app not found in the default location" "fine if you installed elsewhere; otherwise: winget install Ollama.Ollama"
  }
  # Ollama for Windows accelerates on NVIDIA (CUDA) and AMD Radeon (ROCm) —
  # only diagnose CPU-only when neither is present.
  $gpuNames = @()
  try { $gpuNames = @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object { $_.Name }) } catch { }
  $hasNvidia = [bool](Get-Command nvidia-smi -ErrorAction SilentlyContinue) -or (($gpuNames -match "NVIDIA").Count -gt 0)
  $hasAmd = ($gpuNames -match "AMD|Radeon").Count -gt 0
  if ($hasNvidia) {
    Write-Ok "NVIDIA GPU detected (models run CUDA-accelerated)"
  } elseif ($hasAmd) {
    Write-Ok "AMD Radeon GPU detected (Ollama accelerates via ROCm on supported models)"
  } else {
    Write-Note "No supported GPU detected - models run on CPU (works, slower)" "stick to the light tier (gemma4:e4b) on CPU-only machines"
  }
  try {
    $ramGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
    if ($ramGb -ge 24) {
      Write-Ok "RAM: ${ramGb} GB (enough for the quality tier + Docker)"
    } elseif ($ramGb -ge 16) {
      Write-Note "RAM: ${ramGb} GB - use the light tier (gemma4:e4b) when Docker runs alongside" "Settings -> Model -> gemma4:e4b"
    } else {
      Write-Note "RAM: ${ramGb} GB - tight. Use gemma4:e2b/e4b and consider skipping Open WebUI" "docker compose up -d cockpit   (cockpit only)"
    }
  } catch { }

  Write-Host ""
  Write-Say "Engine runtime"
  if (Test-Engine) {
    Write-Ok "Ollama serving on :11434"
    foreach ($m in @("gemma4:e4b", "embeddinggemma")) {
      if (Test-ModelPulled $m) { Write-Ok "model $m pulled" }
      else { Write-Bad "model $m not pulled" "ollama pull $m   (or just: .\haven.ps1 up)" }
    }
    if (Test-ModelPulled "gemma4:12b") {
      Write-Ok "model gemma4:12b pulled (quality tier, GGUF)"
    } else {
      Write-Note "model gemma4:12b not pulled (optional quality tier)" "ollama pull gemma4:12b"
    }
    if (Test-ModelPulled "gemma4:12b-mlx") {
      Write-Bad "gemma4:12b-mlx is in your model list - MLX is Apple Silicon ONLY and won't run here" "ollama rm gemma4:12b-mlx; ollama pull gemma4:12b   (then pick gemma4:12b in Settings -> Model)"
    }
  } else {
    Write-Bad "Ollama isn't serving on :11434" "start Ollama from the Start menu (or: .\haven.ps1 up)"
  }

  Write-Host ""
  Write-Say "Docker"
  if (-not (Test-DockerInstalled)) {
    Write-Bad "Docker isn't installed" "install Docker Desktop (WSL2 backend): https://www.docker.com/products/docker-desktop/"
  } elseif (Test-DockerUp) {
    Write-Ok "Docker daemon running"
    $running = @()
    try { $running = @(docker compose ps --status running --services 2>$null) } catch { }
    if ($running -contains "cockpit") { Write-Ok "cockpit container running" }
    else { Write-Note "cockpit container not running" ".\haven.ps1 up" }
    if ($running -contains "open-webui") { Write-Ok "open-webui container running" }
    else { Write-Note "open-webui container not running" ".\haven.ps1 up" }
  } else {
    Write-Bad "Docker daemon isn't running" ".\haven.ps1 up   (auto-starts Docker Desktop)"
  }

  Write-Host ""
  Write-Say "Privacy"
  if (Test-DockerInstalled) {
    $composeConfig = Get-ComposeConfig
    if ($composeConfig) {
      Test-PrivacyResolved $composeConfig
    } else {
      Write-Note "docker compose config produced no output - checked the compose file textually instead" "run 'docker compose config' directly to see the parser error"
      $composeContent = Get-Content -Raw -Path (Join-Path $PSScriptRoot "docker-compose.yml") -ErrorAction SilentlyContinue
      Test-PrivacyTextual $composeContent
    }
  } else {
    Write-Note "Docker CLI not found - checked the compose file textually" ""
    $composeContent = Get-Content -Raw -Path (Join-Path $PSScriptRoot "docker-compose.yml") -ErrorAction SilentlyContinue
    Test-PrivacyTextual $composeContent
  }

  Write-Host ""
  Write-Say "Surfaces"
  $h = Get-CockpitHealth
  if ($null -ne $h -and $h.ok) {
    Write-Ok "Cockpit healthy at $CockpitUrl"
  } elseif ($null -ne $h) {
    Write-Bad "Cockpit is up but unhealthy (reason: $($h.reason))" "fix the engine findings above, then refresh"
  } else {
    Write-Note "Cockpit not responding at $CockpitUrl" ".\haven.ps1 up   (Docker)  -  or local dev: cd cockpit; npm run dev"
  }
  if (Test-Owui) {
    Write-Ok "Open WebUI responding at $OwuiUrl"
  } else {
    Write-Note "Open WebUI not responding at $OwuiUrl" ".\haven.ps1 up   (first boot downloads its embedder - give it a few minutes)"
  }

  Write-Host ""
  Write-Say "Voice capture (optional)"
  # The Docker cockpit bundles ffmpeg + whisper-cli and mounts the model; host
  # ffmpeg/whisper-cli are only needed for a local `npm run dev` run.
  $home2 = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
  $whisperModel = if ($env:WHISPER_MODEL) { $env:WHISPER_MODEL } else { Join-Path $home2 ".cache\whisper\ggml-base.en.bin" }
  if ($whisperModel -and (Test-Path $whisperModel)) {
    Write-Ok "whisper model present (mounted into the Docker cockpit for voice)"
  } else {
    # --ssl-revoke-best-effort: behind a corporate TLS-inspection proxy the
    # revocation (CRL/OCSP) endpoint is usually unreachable, so a plain curl.exe
    # dies with CRYPT_E_NO_REVOCATION_CHECK. The flag keeps full cert-trust
    # validation and only tolerates an unreachable revocation server (safe on
    # open networks too — unlike --ssl-no-revoke, which skips revocation entirely).
    Write-Note "whisper model missing - voice capture stays off (everything else works)" "mkdir `"$env:USERPROFILE\.cache\whisper`" -Force; curl.exe -L --ssl-revoke-best-effort -o `"$env:USERPROFILE\.cache\whisper\ggml-base.en.bin`" https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin"
  }
  $whisperBin = if ($env:WHISPER_BIN) { $env:WHISPER_BIN } else { "whisper-cli" }
  $ffmpegBin  = if ($env:FFMPEG_BIN)  { $env:FFMPEG_BIN }  else { "ffmpeg" }
  $hasWhisper = [bool](Get-Command $whisperBin -ErrorAction SilentlyContinue)
  $hasFfmpeg  = [bool](Get-Command $ffmpegBin -ErrorAction SilentlyContinue)
  if ($hasWhisper -and $hasFfmpeg) {
    Write-Ok "host whisper-cli + ffmpeg installed (for local npm run dev)"
  } else {
    Write-Note "host whisper-cli / ffmpeg missing - only needed for local 'npm run dev'; the Docker cockpit bundles them" "ffmpeg: winget install Gyan.FFmpeg   whisper: grab whisper-bin-x64.zip from https://github.com/ggml-org/whisper.cpp/releases, unzip, add to PATH (the binary may be named main.exe or whisper-cli.exe; set WHISPER_BIN if so)"
  }

  Write-Host ""
  if ($script:Fails -eq 0) {
    Write-Say "Everything required looks good."
  } else {
    Write-Say "$($script:Fails) problem(s) found - fixes are listed above."
    exit 1
  }
}

function Invoke-Status {
  if (Test-Engine) {
    $count = (Get-EngineModelNames).Count
    Write-Ok "Engine      up on :11434 ($count models pulled)"
  } else {
    Write-Bad "Engine      down" "start Ollama from the Start menu (or: .\haven.ps1 up)"
  }

  $h = Get-CockpitHealth
  if ($null -ne $h -and $h.ok) {
    Write-Ok "Cockpit     $CockpitUrl"
  } elseif ($null -ne $h) {
    Write-Note "Cockpit     up, but engine unhealthy (reason: $($h.reason))" ".\haven.ps1 doctor"
  } else {
    Write-Bad "Cockpit     down" ".\haven.ps1 up"
  }

  if (Test-Owui) {
    Write-Ok "Open WebUI  $OwuiUrl"
  } else {
    Write-Bad "Open WebUI  down" ".\haven.ps1 up"
  }

  if (-not (Test-DockerInstalled)) {
    Write-Bad "Docker      not installed" "install Docker Desktop: https://www.docker.com/products/docker-desktop/"
  } elseif (Test-DockerUp) {
    Write-Ok "Docker      daemon running"
  } else {
    Write-Bad "Docker      daemon down" ".\haven.ps1 up   (auto-starts Docker Desktop)"
  }

  if ($script:Fails -gt 0) { exit 1 }
}

function Invoke-Up {
  Write-Say "> Haven Desk up (Windows)"
  $dockerStarted = $false

  # 0) Docker preflight - FIRST, before anything slow. A stopped daemon used to
  # be discovered only after minutes of model pulls; now a missing install
  # fails fast, and a stopped Docker Desktop is auto-started in the BACKGROUND
  # so it boots (WSL2 and all) while the engine comes up and the models get ready.
  if (-not (Test-DockerUp)) {
    if (-not (Test-DockerInstalled) -and -not (Find-DockerDesktopExe)) {
      Write-Bad "Docker isn't installed" ".\haven setup   (installs Docker Desktop + Ollama)"
      exit 1
    }
    if (Start-DockerDesktop) {
      Write-Host "  starting Docker Desktop in the background (it boots while the models get ready)..."
      $dockerStarted = $true
    } else {
      Write-Note "Docker daemon isn't running and Docker Desktop wasn't found to auto-start" "start your Docker provider now, in another window - containers are the last step"
    }
  }

  # 1) Engine - native Ollama (GPU when present, never in Docker).
  if (-not (Test-Engine)) {
    if (Test-OllamaApp) {
      Write-Host "  starting the Ollama app..."
      Start-Process -FilePath $OllamaAppExe | Out-Null
      if (-not (Wait-Dots 30 { Test-Engine } "waiting for Ollama on :11434")) {
        Write-Bad "Ollama didn't come up on :11434 within 30s" ".\haven.ps1 doctor"
        exit 1
      }
    } elseif (Get-Command ollama -ErrorAction SilentlyContinue) {
      Write-Host "  Ollama app not found; starting 'ollama serve' in the background..."
      Start-Process -FilePath "ollama" -ArgumentList "serve" -WindowStyle Hidden | Out-Null
      if (-not (Wait-Dots 20 { Test-Engine } "waiting for Ollama on :11434")) {
        Write-Bad "Ollama didn't start" ".\haven.ps1 doctor"
        exit 1
      }
    } else {
      Write-Bad "Ollama isn't installed" "winget install Ollama.Ollama   (or https://ollama.com/download/windows)"
      exit 1
    }
  }
  Write-Ok "engine up on :11434"

  # 2) Models (light + quality tiers + the embedder). pull-models skips tags
  # that are already present, so this is seconds on every run after the first.
  # It needs the ollama CLI; the installer adds it to the USER PATH, which a
  # same-session terminal may not have picked up yet — self-heal from the app
  # directory.
  if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    $ollamaDir = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "Programs\Ollama" } else { $null }
    if ($ollamaDir -and (Test-Path (Join-Path $ollamaDir "ollama.exe"))) {
      $env:Path = "$ollamaDir;$env:Path"
    } else {
      Write-Bad "the 'ollama' CLI isn't on PATH (needed to pull models)" "open a NEW terminal after installing Ollama, or: winget install Ollama.Ollama"
      exit 1
    }
  }
  & (Join-Path $PSScriptRoot "scripts\pull-models.ps1")
  if ($LASTEXITCODE -ne 0) { exit 1 }

  # 3) Containers - if Docker Desktop was auto-started in step 0 it's usually
  # ready by now; wait out the rest of its boot (a WSL2 cold start can take a
  # couple of minutes) instead of bailing.
  if (-not (Test-DockerUp)) {
    if (-not (Wait-Dots 180 { Test-DockerUp } "waiting for the Docker daemon")) {
      if ($dockerStarted) {
        Write-Bad "Docker didn't come up within 3 minutes - a FIRST launch waits for you in its setup dialog (WSL2 may ask to reboot)" "finish Docker Desktop's startup, then re-run: .\haven up   (models are cached - the re-run takes seconds)"
      } else {
        Write-Bad "Docker daemon isn't running" "start Docker Desktop, then re-run: .\haven up   (models are cached - the re-run takes seconds)"
      }
      exit 1
    }
  }
  Write-Ok "docker daemon running"
  # The cockpit does calendar-day math (due dates, Today panel); hand it the
  # host timezone as an IANA name or the container computes days in UTC.
  # TryConvertWindowsIdToIanaId needs .NET 6+ (pwsh 7) — skip quietly on 5.1.
  if (-not $env:TZ) {
    try {
      $iana = $null
      if ([System.TimeZoneInfo]::TryConvertWindowsIdToIanaId([System.TimeZoneInfo]::Local.Id, [ref]$iana) -and $iana) {
        $env:TZ = $iana
      }
    } catch { }
  }
  # Voice model lives on the host and is bind-mounted into the cockpit; ${HOME}
  # isn't set for compose on Windows, so resolve the dir here.
  if (-not $env:WHISPER_MODEL_DIR) {
    $whome = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
    $env:WHISPER_MODEL_DIR = Join-Path $whome ".cache\whisper"
  }
  Write-Host "  building & starting containers..."
  docker compose up -d --build
  if ($LASTEXITCODE -ne 0) {
    Write-Bad "docker compose failed" "check the output above; .\haven.ps1 doctor"
    exit 1
  }

  # 4) Wait for the surfaces (OWUI's first boot downloads an embedder - minutes).
  if (-not (Wait-Dots 90 { Test-Cockpit } "waiting for the cockpit")) { Write-Note "cockpit still starting" ".\haven.ps1 status in a minute" }
  if (-not (Wait-Dots 30 { Test-Owui } "waiting for Open WebUI")) { Write-Note "open webui still starting (first boot is slow)" ".\haven.ps1 status in a few minutes" }

  Write-Host ""
  Write-Say "Haven Desk is running"
  Write-Host "   Cockpit:     $CockpitUrl"
  Write-Host "   Open WebUI:  $OwuiUrl"
  Write-Host "   Stop:        .\haven.ps1 down    Inspect: .\haven.ps1 status / .\haven.ps1 doctor"
}

function Invoke-Setup {
  Write-Say "> Haven Desk setup - install the two prerequisites (Docker Desktop + Ollama)"
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Write-Bad "winget isn't available (needed to install the prerequisites)" "install 'App Installer' from the Microsoft Store, then re-run .\haven setup - or install Docker Desktop and Ollama manually from their sites"
    exit 1
  }

  if (Test-DockerInstalled) {
    Write-Ok "Docker already installed"
  } else {
    Write-Host "  installing Docker Desktop (winget)..."
    winget install -e --id Docker.DockerDesktop --accept-source-agreements --accept-package-agreements
    if ($LASTEXITCODE -ne 0) { Write-Bad "Docker Desktop install failed" "install manually: https://www.docker.com/products/docker-desktop/" }
    else { Write-Note "Launch Docker Desktop once to finish its setup (enables the WSL2 backend; it may ask to log out or reboot)" }
  }

  if ((Get-Command ollama -ErrorAction SilentlyContinue) -or (Test-OllamaApp)) {
    Write-Ok "Ollama already installed"
  } else {
    Write-Host "  installing Ollama (winget)..."
    winget install -e --id Ollama.Ollama --accept-source-agreements --accept-package-agreements
    if ($LASTEXITCODE -ne 0) { Write-Bad "Ollama install failed" "install manually: https://ollama.com/download/windows" }
    else { Write-Note "Open a NEW terminal afterwards so the ollama CLI lands on PATH (haven up also self-heals this)" }
  }

  Write-Host ""
  if ($script:Fails -eq 0) {
    Write-Say "Setup done. Start everything with: .\haven up"
  } else {
    Write-Say "Fix the item(s) above, then: .\haven up"
    exit 1
  }
}

function Invoke-Down {
  Write-Say "> Haven Desk down"
  if (Test-DockerUp) {
    docker compose down
    if ($LASTEXITCODE -ne 0) {
      Write-Bad "docker compose down failed" "check Docker Desktop and the compose output above"
      exit 1
    }
    Write-Ok "containers stopped & removed (data lives in named volumes)"
  } else {
    Write-Note "Docker isn't running - nothing to stop"
  }
  Write-Host "  Native Ollama and Docker Desktop keep running - quit them from the tray if you want the RAM back."
}

function Show-Usage {
  Write-Host @"
Haven Desk - local AI cockpit (Windows)

  .\haven setup    one-time: install the prerequisites (Docker Desktop + Ollama)
  .\haven up       start everything: native Ollama + models + containers
  .\haven down     stop the containers (native Ollama keeps running)
  .\haven status   one-line state of engine / cockpit / Open WebUI / Docker
  .\haven doctor   full preflight: Ollama install, GPU/RAM, models, Docker,
                   surfaces, optional voice deps - with fix-it commands

Quality tier on Windows is gemma4:12b (GGUF). gemma4:12b-mlx is Apple Silicon
only. Default chat model everywhere is gemma4:e4b (light, ~4 GB).
"@
}

switch ($Command.ToLower()) {
  "setup"  { Invoke-Setup }
  "up"     { Invoke-Up }
  "down"   { Invoke-Down }
  "status" { Invoke-Status }
  "doctor" { Invoke-Doctor }
  "help"   { Show-Usage }
  default  {
    Write-Host "unknown command: $Command"
    Write-Host ""
    Show-Usage
    exit 1
  }
}
