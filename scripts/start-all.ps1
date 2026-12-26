<#
.SYNOPSIS
Starts all ADIP NestJS backend microservices locally without Docker Compose.

.DESCRIPTION
Discovers application projects from nest-cli.json, launches each service
simultaneously via Node + ts-node + tsconfig-paths, tracks PIDs in ./pids,
writes logs to ./logs, and probes /health for startup readiness.
#>
[CmdletBinding()]
param(
    [string[]]$Services,
    [int]$StartupTimeoutSeconds = 15
)

$ErrorActionPreference = 'Stop'

$BackendRoot = Split-Path -Parent $PSScriptRoot
$NestCliPath = Join-Path $BackendRoot 'nest-cli.json'
$EnvPath = Join-Path $BackendRoot '.env'
$TsNodeBin = Join-Path $BackendRoot 'node_modules\ts-node\dist\bin.js'
$PidsDir = Join-Path $BackendRoot 'pids'
$LogsDir = Join-Path $BackendRoot 'logs'

if (-not (Test-Path $NestCliPath)) {
    Write-Error "nest-cli.json not found at $NestCliPath"
    exit 1
}

if (-not (Test-Path $EnvPath)) {
    Write-Error ".env not found at $EnvPath. Create it first (e.g. copy .env.example or run 'npm run setup:env')."
    exit 1
}

if (-not (Test-Path $TsNodeBin)) {
    Write-Error "ts-node not found at $TsNodeBin. Run 'npm install' in $BackendRoot first."
    exit 1
}

New-Item -ItemType Directory -Path $PidsDir -Force | Out-Null
New-Item -ItemType Directory -Path $LogsDir -Force | Out-Null

$nestCli = Get-Content -Raw -Path $NestCliPath | ConvertFrom-Json
$ServiceFilter = @()
if ($Services) {
    $ServiceFilter = @($Services | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })
}
$discovered = @()

foreach ($prop in $nestCli.projects.PSObject.Properties) {
    $name = $prop.Name
    $proj = $prop.Value
    if ($proj.type -ne 'application') {
        continue
    }
    if ($ServiceFilter.Count -gt 0 -and ($ServiceFilter -notcontains $name)) {
        continue
    }

    $sourceRootRel = ($proj.sourceRoot -replace '/', '\')
    $entryName = if ($proj.entryFile) { $proj.entryFile } else { 'main' }
    $entryRel = Join-Path $sourceRootRel "$entryName.ts"
    $entryAbs = Join-Path $BackendRoot $entryRel

    if (-not (Test-Path $entryAbs)) {
        Write-Warning "Skipping '$name': entry file not found at $entryAbs"
        continue
    }

    $port = $null
    $entryContent = Get-Content -Raw -Path $entryAbs
    if ($entryContent -match 'defaultPort\s*:\s*(\d+)') {
        $port = [int]$Matches[1]
    }

    $discovered += [PSCustomObject]@{
        Name     = $name
        EntryRel = $entryRel
        Port     = $port
    }
}

if ($ServiceFilter.Count -gt 0) {
    $knownNames = $discovered | ForEach-Object { $_.Name }
    foreach ($requested in $ServiceFilter) {
        if ($knownNames -notcontains $requested) {
            Write-Error "Unknown application service '$requested' in nest-cli.json."
            exit 1
        }
    }
}

if ($discovered.Count -eq 0) {
    Write-Error 'No application microservices found to start.'
    exit 1
}

# Avoid leaking a single PORT from the caller's environment to every service.
$previousPort = $env:PORT
Remove-Item Env:PORT -ErrorAction SilentlyContinue

$launched = @()

try {
    Write-Host "Starting $($discovered.Count) backend microservices from $BackendRoot..." -ForegroundColor Cyan

    foreach ($svc in $discovered) {
        $pidFile = Join-Path $PidsDir "$($svc.Name).pid"
        $outLog = Join-Path $LogsDir "$($svc.Name).out.log"
        $errLog = Join-Path $LogsDir "$($svc.Name).err.log"

        if (Test-Path $pidFile) {
            $existingPidText = (Get-Content -Raw -Path $pidFile -ErrorAction SilentlyContinue)
            if ($existingPidText -and ($existingPidText.Trim() -match '^\d+$')) {
                $existingPid = [int]$existingPidText.Trim()
                $existingProc = Get-Process -Id $existingPid -ErrorAction SilentlyContinue
                if ($existingProc) {
                    Write-Host "  [$($svc.Name)] already running (PID $existingPid, port $($svc.Port))." -ForegroundColor Yellow
                    $launched += [PSCustomObject]@{
                        Name    = $svc.Name
                        Port    = $svc.Port
                        Process = $existingProc
                        PidFile = $pidFile
                        OutLog  = $outLog
                        ErrLog  = $errLog
                        Reused  = $true
                    }
                    continue
                }
            }
            Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
        }

        if ($svc.Port) {
            $portInUse = Get-NetTCPConnection -LocalPort $svc.Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($portInUse) {
                Write-Warning "  [$($svc.Name)] port $($svc.Port) is already in use by PID $($portInUse.OwningProcess); skipping launch."
                continue
            }
        }

        # Clear previous session logs for a clean startup view.
        Set-Content -Path $outLog -Value '' -Encoding UTF8
        Set-Content -Path $errLog -Value '' -Encoding UTF8

        $nodeArgs = @(
            $TsNodeBin,
            '-T',
            '-r', 'tsconfig-paths/register',
            $svc.EntryRel
        )

        $proc = Start-Process -FilePath 'node' `
            -ArgumentList $nodeArgs `
            -WorkingDirectory $BackendRoot `
            -WindowStyle Hidden `
            -RedirectStandardOutput $outLog `
            -RedirectStandardError $errLog `
            -PassThru

        Set-Content -Path $pidFile -Value $proc.Id -Encoding ASCII

        $launched += [PSCustomObject]@{
            Name    = $svc.Name
            Port    = $svc.Port
            Process = $proc
            PidFile = $pidFile
            OutLog  = $outLog
            ErrLog  = $errLog
            Reused  = $false
        }
    }
}
finally {
    if ($null -ne $previousPort) {
        $env:PORT = $previousPort
    }
}

if ($launched.Count -eq 0) {
    Write-Host 'No microservices were started.' -ForegroundColor Yellow
    exit 0
}

# Wait briefly for processes to bind ports or report early exit.
$deadline = (Get-Date).AddSeconds($StartupTimeoutSeconds)
$readyMap = @{}

while ((Get-Date) -lt $deadline) {
    $allSettled = $true
    foreach ($item in $launched) {
        if ($readyMap.ContainsKey($item.Name)) {
            continue
        }

        $item.Process.Refresh()
        if ($item.Process.HasExited) {
            $readyMap[$item.Name] = 'FAILED'
            continue
        }

        if ($item.Port) {
            try {
                $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$($item.Port)/health" -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
                if ($resp.StatusCode -eq 200) {
                    $readyMap[$item.Name] = 'RUNNING'
                    continue
                }
            }
            catch {
                # Service may still be booting.
            }
            $allSettled = $false
        }
        else {
            $readyMap[$item.Name] = 'RUNNING'
        }
    }

    if ($allSettled) {
        break
    }
    Start-Sleep -Milliseconds 500
}

Write-Host ''
Write-Host 'Service Status Summary:' -ForegroundColor Cyan

$hasFailure = $false
foreach ($item in $launched) {
    $item.Process.Refresh()
    $status = if ($readyMap.ContainsKey($item.Name)) {
        $readyMap[$item.Name]
    }
    elseif ($item.Process.HasExited) {
        'FAILED'
    }
    else {
        'STARTING'
    }

    $portLabel = if ($item.Port) { ":$($item.Port)" } else { 'n/a' }

    if ($status -eq 'RUNNING') {
        Write-Host ("  [RUNNING ] {0,-18} PID={1,-7} Port={2,-6} Log=logs/{0}.out.log" -f $item.Name, $item.Process.Id, $portLabel) -ForegroundColor Green
    }
    elseif ($status -eq 'STARTING') {
        Write-Host ("  [STARTING] {0,-18} PID={1,-7} Port={2,-6} Log=logs/{0}.out.log" -f $item.Name, $item.Process.Id, $portLabel) -ForegroundColor Yellow
    }
    else {
        $hasFailure = $true
        if (-not $item.Reused) {
            Remove-Item $item.PidFile -Force -ErrorAction SilentlyContinue
        }
        try {
            $item.Process.WaitForExit(100) | Out-Null
        }
        catch {
        }
        $exitCodeText = if ($null -ne $item.Process.ExitCode) { $item.Process.ExitCode } else { 'non-zero' }
        Write-Host ("  [FAILED  ] {0,-18} ExitCode={1} Port={2,-6} ErrLog=logs/{0}.err.log" -f $item.Name, $exitCodeText, $portLabel) -ForegroundColor Red
        $errLines = @()
        if (Test-Path $item.ErrLog) {
            $errLines += Get-Content -Path $item.ErrLog -TotalCount 5 -ErrorAction SilentlyContinue |
                ForEach-Object { $_ -replace '\x1b\[[0-9;]*m', '' } |
                Where-Object { $_.Trim() -ne '' } |
                Select-Object -First 3
        }
        if ($errLines.Count -eq 0 -and (Test-Path $item.OutLog)) {
            $errLines += Get-Content -Path $item.OutLog -TotalCount 5 -ErrorAction SilentlyContinue |
                ForEach-Object { $_ -replace '\x1b\[[0-9;]*m', '' } |
                Where-Object { $_.Trim() -ne '' } |
                Select-Object -First 3
        }
        foreach ($line in $errLines) {
            Write-Host "             $line" -ForegroundColor DarkRed
        }
    }
}

Write-Host ''
Write-Host 'To stop all running services: .\scripts\stop-all.ps1' -ForegroundColor DarkGray

if ($hasFailure) {
    exit 1
}
