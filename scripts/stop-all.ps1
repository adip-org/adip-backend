<#
.SYNOPSIS
Gracefully stops all ADIP backend microservices started by start-all.ps1.

.DESCRIPTION
Reads tracked PID files from ./pids, attempts graceful process-tree shutdown
across all running services concurrently so NestJS shutdown hooks can run,
falls back to forceful termination after a timeout if necessary, and cleans up
PID files.
#>
[CmdletBinding()]
param(
    [string[]]$Services,
    [int]$TimeoutSeconds = 3
)

$ErrorActionPreference = 'Stop'

$BackendRoot = Split-Path -Parent $PSScriptRoot
$PidsDir = Join-Path $BackendRoot 'pids'

if (-not (Test-Path $PidsDir)) {
    Write-Host 'No tracked backend microservice processes found.' -ForegroundColor Yellow
    exit 0
}

$ServiceFilter = @()
if ($Services) {
    $ServiceFilter = @($Services | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })
}

$pidFiles = Get-ChildItem -Path $PidsDir -Filter '*.pid' -File -ErrorAction SilentlyContinue
if ($ServiceFilter.Count -gt 0) {
    $pidFiles = $pidFiles | Where-Object { $ServiceFilter -contains $_.BaseName }
}

if (-not $pidFiles -or $pidFiles.Count -eq 0) {
    Write-Host 'No tracked backend microservice processes found.' -ForegroundColor Yellow
    exit 0
}

Write-Host "Stopping $($pidFiles.Count) tracked backend microservice(s)..." -ForegroundColor Cyan

$activeTargets = @()

foreach ($file in $pidFiles) {
    $name = $file.BaseName
    $rawPid = (Get-Content -Raw -Path $file.FullName -ErrorAction SilentlyContinue)
    if (-not $rawPid -or ($rawPid.Trim() -notmatch '^\d+$')) {
        Remove-Item $file.FullName -Force -ErrorAction SilentlyContinue
        Write-Host "  [$name] removed invalid PID file." -ForegroundColor Yellow
        continue
    }

    $targetPid = [int]$rawPid.Trim()
    $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue

    if (-not $proc) {
        Remove-Item $file.FullName -Force -ErrorAction SilentlyContinue
        Write-Host "  [$name] already stopped (PID $targetPid)." -ForegroundColor DarkGray
        continue
    }

    # Attempt graceful shutdown of the process tree first.
    try {
        $null = & taskkill.exe /PID $targetPid /T 2>&1
    }
    catch {
        # Ignore and evaluate wait loop below.
    }

    $activeTargets += [PSCustomObject]@{
        Name    = $name
        Pid     = $targetPid
        Process = $proc
        PidFile = $file.FullName
        Stopped = $false
    }
}

if ($activeTargets.Count -gt 0) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        $pending = $false
        foreach ($item in $activeTargets) {
            if ($item.Stopped) {
                continue
            }
            $item.Process.Refresh()
            if ($item.Process.HasExited) {
                $item.Stopped = $true
                Remove-Item $item.PidFile -Force -ErrorAction SilentlyContinue
                Write-Host "  [$($item.Name)] stopped gracefully (PID $($item.Pid))." -ForegroundColor Green
            }
            else {
                $pending = $true
            }
        }
        if (-not $pending) {
            break
        }
        Start-Sleep -Milliseconds 250
    }

    foreach ($item in $activeTargets) {
        if ($item.Stopped) {
            continue
        }
        $item.Process.Refresh()
        if ($item.Process.HasExited) {
            Remove-Item $item.PidFile -Force -ErrorAction SilentlyContinue
            Write-Host "  [$($item.Name)] stopped gracefully (PID $($item.Pid))." -ForegroundColor Green
            continue
        }

        try {
            $null = & taskkill.exe /PID $item.Pid /T /F 2>&1
            $item.Process.WaitForExit(3000) | Out-Null
        }
        catch {
            Stop-Process -Id $item.Pid -Force -ErrorAction SilentlyContinue
        }

        $stillAlive = Get-Process -Id $item.Pid -ErrorAction SilentlyContinue
        if (-not $stillAlive) {
            Remove-Item $item.PidFile -Force -ErrorAction SilentlyContinue
            Write-Host "  [$($item.Name)] stopped (forced after ${TimeoutSeconds}s timeout, PID $($item.Pid))." -ForegroundColor Yellow
        }
        else {
            Write-Warning "  [$($item.Name)] failed to stop PID $($item.Pid)."
        }
    }
}
