# The startup task of the Windows machine, run as the standard user `ci`: take the single-use registration the
# laptop left on the share, run exactly one job with it and power the machine off. The registration is data: its
# text goes into one environment variable for the runner and is never evaluated. A missing or empty registration
# takes no job. Fixed progress lines go to the first serial port, which the laptop's journal records; the
# registration never goes there. The private manual owns the machine.
$ErrorActionPreference = 'Stop'

# Monitoring must never stop a job or keep the machine from powering off, so a line that cannot be written is dropped.
function Write-SerialLine {
    [Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidUsingEmptyCatchBlock', '', Justification = 'A monitoring line that cannot be written is dropped on purpose so it never stops a job.')]
    param([string]$Text)
    try {
        $port = [System.IO.Ports.SerialPort]::new('COM1', 115200)
        try {
            $port.Open()
            $port.WriteLine($Text)
        } finally {
            $port.Dispose()
        }
    } catch {
    }
}

try {
    Write-SerialLine 'fabraik-ci: looking for registration'
    # The share may not answer yet this early in the boot: one read every five seconds, for five minutes.
    $registration = $null
    for ($attempt = 1; $attempt -le 60 -and $null -eq $registration; $attempt++) {
        try {
            $registration = [string](Get-Content -Raw -LiteralPath '\\host.lan\Data\jit')
        } catch {
            Start-Sleep -Seconds 5
        }
    }
    if (-not [string]::IsNullOrWhiteSpace($registration)) {
        $env:ACTIONS_RUNNER_INPUT_JITCONFIG = $registration.Trim()
        Write-SerialLine 'fabraik-ci: registration found, runner starting'
        & 'C:\actions-runner\run.cmd'
        Write-SerialLine 'fabraik-ci: runner ended'
    } else {
        Write-SerialLine 'fabraik-ci: no registration, taking no job'
    }
} finally {
    Write-SerialLine 'fabraik-ci: powering off'
    shutdown.exe /s /f /t 0
}
