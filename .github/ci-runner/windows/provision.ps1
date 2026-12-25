# Provisions the golden disk of the Windows machine, once, started by hand in the freshly installed build guest
# after Windows has been brought up to date there. It first refuses, changing nothing, unless the two scripts the
# golden disk keeps are the tracked ones and Windows Update reports the guest current. Then it installs every tool
# from C:\OEM after their hashes have been checked by hand, applies the machine settings, creates the
# standard user `ci` and the startup task that runs one job as that user, checks the result and powers off. It
# runs as the installation's administrator. Tool installers come from C:\OEM; Windows Update may contact
# Microsoft. scripts/lib/ci-gate.test.mjs pins these
# preparation inputs; the private manual owns building the disk, checking hashes and reading the log this writes.
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidUsingWriteHost', '', Justification = 'Its lines are the provisioning progress the transcript records, written for the person at the console.')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidUsingConvertToSecureStringWithPlainText', '', Justification = 'The password is random, generated here and never written anywhere; New-LocalUser and Set-LocalUser take only a SecureString.')]
param()
$ErrorActionPreference = 'Stop'
# Windows PowerShell draws a progress bar for every archive entry, which makes expanding an archive many times slower.
$ProgressPreference = 'SilentlyContinue'

$pwshVersion = '7.6.6'
$runnerVersion = '2.338.0'
$nodeVersion = '26.15.1'

$log = 'C:\OEM\provision.log'
$pwsh = 'C:\Program Files\PowerShell\7\pwsh.exe'
$toolCache = "C:\actions-runner\_work\_tool\node\$nodeVersion"
$winlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
$terminalServer = 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server'
$administratorsGroup = 'S-1-5-32-544'

# Runs one program to its end, copies what it printed into the transcript and stops on an exit code that is not
# a success. Start-Process is used because a transcript does not record what a directly started program prints.
function Invoke-Tool {
    param([string]$Path, [string]$Arguments, [int[]]$Success = @(0))
    $printed = "$env:TEMP\provision-tool.out", "$env:TEMP\provision-tool.err"
    $process = Start-Process -FilePath $Path -ArgumentList $Arguments -Wait -PassThru -NoNewWindow -RedirectStandardOutput $printed[0] -RedirectStandardError $printed[1]
    Get-Content -Path $printed | Out-Host
    if ($Success -notcontains $process.ExitCode) { throw "$Path $Arguments exited with code $($process.ExitCode)" }
}

function New-RandomPassword {
    [Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'It only returns random text and changes no system state.')]
    param()
    $bytes = New-Object byte[] 32
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $generator.GetBytes($bytes)
    $generator.Dispose()
    [Convert]::ToBase64String($bytes)
}

function Get-MachinePathFolder {
    [Environment]::GetEnvironmentVariable('Path', 'Machine') -split ';' | Where-Object { $_ }
}

function Get-AdministratorSid {
    (Get-LocalGroupMember -SID $administratorsGroup).SID.Value
}

# secedit writes the user rights as Unicode text, one `Right = *SID,*SID` line per right under [Privilege Rights].
function Get-UserRightLine {
    $file = "$env:TEMP\provision-rights.inf"
    try {
        Invoke-Tool 'secedit.exe' "/export /cfg `"$file`" /areas USER_RIGHTS"
        Get-Content -Path $file
    } finally {
        Remove-Item -Path $file -Force -ErrorAction SilentlyContinue
    }
}

# secedit lists a local account by its name and every other holder as *SID, so each entry is resolved to a SID.
function Get-UserRightHolder {
    param([string]$Right)
    $line = @(Get-UserRightLine) -match "^$Right\s*="
    if (-not $line) { return }
    foreach ($entry in ($line[0] -split '=', 2)[1] -split ',') {
        $name = $entry.Trim()
        if ($name.StartsWith('*')) { $name.Substring(1) }
        elseif ($name) { ([System.Security.Principal.NTAccount]$name).Translate([System.Security.Principal.SecurityIdentifier]).Value }
    }
}

# Registering the task from a script does not grant the batch logon right that its password logon needs, as the
# Task Scheduler window does. It is the only right `ci` gets; every other exported line is written back unchanged.
function Grant-BatchLogonRight {
    param([string]$Sid)
    $template = "$env:TEMP\provision-rights.inf"
    $database = "$env:TEMP\provision-rights.sdb"
    $rights = @(Get-UserRightLine)
    if ($rights -match '^SeBatchLogonRight\s*=') {
        $rights = $rights -replace '^(SeBatchLogonRight\s*=.*)$', "`$1,*$Sid"
    } else {
        $rights = $rights | ForEach-Object { $_; if ($_.Trim() -eq '[Privilege Rights]') { "SeBatchLogonRight = *$Sid" } }
    }
    try {
        $rights | Set-Content -Path $template -Encoding Unicode
        Invoke-Tool 'secedit.exe' "/configure /db `"$database`" /cfg `"$template`" /areas USER_RIGHTS"
    } finally {
        Remove-Item -Path $template, $database -Force -ErrorAction SilentlyContinue
    }
}

# A check passes by returning what it found and fails by throwing; either way it writes one named line.
$failedChecks = 0
function Test-Machine {
    param([string]$Name, [scriptblock]$Check)
    try {
        Write-Host ('check passed: {0}: {1}' -f $Name, (& $Check))
    } catch {
        $script:failedChecks++
        Write-Host ('check FAILED: {0}: {1}' -f $Name, $_)
    }
}

# The golden disk keeps both files: its startup task runs run-job.ps1 for every job, and install.bat is the image's
# first-logon script. The build guest can be reached from the laptop for as long as Windows is updated by hand, so
# each must still be the tracked file, byte for byte, when the disk is sealed. The literals are the SHA-256 of the
# tracked files as the guest receives them: the image copies run-job.ps1 unchanged and gives install.bat CRLF line
# endings, which .gitattributes keeps in the checkout. -ne ignores the capitals Get-FileHash prints. A change to
# either file changes its literal here, and this file's own digest is compared by hand (the private manual says how).
$runJobDigest = 'a82348eb73995623c1b634ff6f7aeb37dbd8b2940f6117ff27fa1644531c48c1'
$installDigest = '7a91414fbf000c3906fc9eab1c2f1fb8e01434b4ec073540cdb29aa2ba53f112'
function Assert-GuestScripts {
    [Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseSingularNouns', '', Justification = 'It checks the two guest scripts together, so the plural names what it does.')]
    param()
    foreach ($file in @{ Path = 'C:\OEM\run-job.ps1'; Digest = $runJobDigest }, @{ Path = 'C:\OEM\install.bat'; Digest = $installDigest }) {
        if (-not (Test-Path -LiteralPath $file.Path -PathType Leaf)) { throw "$($file.Path) is missing" }
        $found = (Get-FileHash -Algorithm SHA256 -LiteralPath $file.Path).Hash
        if ($found -ne $file.Digest) { throw "$($file.Path) has the SHA-256 digest $found, not $($file.Digest)" }
    }
    'C:\OEM\run-job.ps1 and C:\OEM\install.bat have the SHA-256 digests this script holds'
}

# The golden disk is sealed at the patch level it has here, because provisioning turns automatic updates off. This
# asks the Windows Update Agent, online, for every software update Windows does not offer as optional (BrowseOnly=0)
# and is not installed. Result code 2 is the agent's "succeeded"; a search that throws or ends with any other code
# leaves the answer unknown, which is a refusal and never "nothing to install". The image pauses Windows Update at
# first logon, so any Pause value recorded in the guest refuses first, and a settings key that cannot be read does too.
function Assert-WindowsCurrent {
    if ((New-Object -ComObject Microsoft.Update.SystemInfo).RebootRequired) { throw 'a restart is pending: restart Windows, then run this script again' }
    try {
        $paused = @((Get-Item -Path 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings' -ErrorAction Stop).GetValueNames() | Where-Object { $_ -like 'Pause*' })
    } catch [System.Management.Automation.ItemNotFoundException] {
        $paused = @()
    } catch {
        throw "the Windows Update pause setting could not be read, so whether updates are paused is unknown: $_"
    }
    if ($paused.Count -ne 0) { throw "Windows Update is paused ($($paused -join ', ')): choose 'Resume updates' in Windows Update, install what it offers, restart, then run this script again" }
    $searcher = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
    $searcher.Online = $true
    try {
        $result = $searcher.Search("IsInstalled=0 and Type='Software' and BrowseOnly=0")
    } catch {
        throw "the Windows Update scan failed, so whether Windows is current is unknown: $_"
    }
    if ($result.ResultCode -ne 2) { throw "the Windows Update scan ended with result code $($result.ResultCode), not 2 for succeeded, so whether Windows is current is unknown" }
    if ($result.Updates.Count -ne 0) { throw "$($result.Updates.Count) updates are waiting: install them in Windows Update, restart, then run this script again: $(@($result.Updates | ForEach-Object { $_.Title }) -join '; ')" }
    'online scan succeeded, no update waiting, no restart pending, no update pause recorded'
}

Start-Transcript -Path $log | Out-Null
# A refusal leaves the guest running and unchanged, and its line names the script that is missing or differs.
try {
    $evidence = Assert-GuestScripts
    Write-Host "script check passed: $evidence"
} catch {
    Write-Host "script check REFUSED, nothing was changed: $_"
    Stop-Transcript | Out-Null
    exit 1
}
# A refusal leaves the guest running and unchanged, for Windows to be updated and this script run again.
try {
    $evidence = Assert-WindowsCurrent
    Write-Host "update gate passed: $evidence"
} catch {
    Write-Host "update gate REFUSED, nothing was changed: $_"
    Stop-Transcript | Out-Null
    exit 1
}
$ready = $false
try {
    $provisioned = $false
    try {
        # The registration share is served without accounts or signing, both of which Windows 11 refuses by default.
        Set-SmbClientConfiguration -EnableInsecureGuestLogons $true -RequireSecuritySignature $false -Force

        Invoke-Tool 'C:\OEM\Git-2.56.0.2-64-bit.exe' '/VERYSILENT /NORESTART /SUPPRESSMSGBOXES /SP-'
        Invoke-Tool 'msiexec.exe' "/i C:\OEM\PowerShell-$pwshVersion-win-x64.msi /quiet /norestart"
        Expand-Archive -Path "C:\OEM\actions-runner-win-x64-$runnerVersion.zip" -DestinationPath 'C:\actions-runner'
        # actions/setup-node takes a version from the tool cache only when the marker file sits beside its folder.
        Expand-Archive -Path "C:\OEM\node-v$nodeVersion-win-x64.zip" -DestinationPath $toolCache
        Rename-Item -Path "$toolCache\node-v$nodeVersion-win-x64" -NewName 'x64'
        New-Item -ItemType File -Path "$toolCache\x64.complete" | Out-Null

        # Git\bin goes first so `shell: bash` finds Git Bash before the Windows bash.exe in System32.
        [Environment]::SetEnvironmentVariable('Path', "C:\Program Files\Git\bin;$([Environment]::GetEnvironmentVariable('Path', 'Machine'))", 'Machine')
        # This script runs under a process-wide Bypass that child shells inherit, and Set-ExecutionPolicy fails
        # when a narrower scope overrides the one it sets, so the variable is lifted for the two calls. It is
        # put back even when one fails, because the checks below load script modules.
        $processPolicy = $env:PSExecutionPolicyPreference
        $env:PSExecutionPolicyPreference = $null
        try {
            foreach ($shell in 'powershell.exe', $pwsh) {
                Invoke-Tool $shell '-NoProfile -Command Set-ExecutionPolicy RemoteSigned -Scope LocalMachine -Force'
            }
        } finally {
            $env:PSExecutionPolicyPreference = $processPolicy
        }
        Set-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' -Name 'LongPathsEnabled' -Value 1 -Type DWord
        New-Item -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Force | Out-Null
        Set-ItemProperty -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Name 'NoAutoUpdate' -Value 1 -Type DWord
        Set-ItemProperty -Path $terminalServer -Name 'fDenyTSConnections' -Value 1 -Type DWord

        # Windows reads the hardware clock as local time and the virtual machine's holds universal time; in any
        # other zone the clock is hours out and GitHub refuses the runner's sign-in as stamped in the future.
        Set-TimeZone -Id 'UTC'

        # The task scheduler takes the password as text. It is random and this script never writes it anywhere;
        # the task scheduler keeps it for the task's logon. The golden disk outlives the default password age,
        # so it never expires.
        $ciPassword = New-RandomPassword
        New-LocalUser -Name 'ci' -Password (ConvertTo-SecureString $ciPassword -AsPlainText -Force) -PasswordNeverExpires | Out-Null
        Add-LocalGroupMember -SID 'S-1-5-32-545' -Member 'ci'
        Grant-BatchLogonRight -Sid (Get-LocalUser -Name 'ci').SID.Value
        Invoke-Tool 'icacls.exe' 'C:\actions-runner /grant ci:(OI)(CI)F /Q'
        $action = New-ScheduledTaskAction -Execute 'powershell' -Argument '-NoProfile -ExecutionPolicy Bypass -File C:\OEM\run-job.ps1'
        $trigger = New-ScheduledTaskTrigger -AtStartup
        # A zero limit is the task scheduler's "no limit"; its default would end a job after three days.
        $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero)
        Register-ScheduledTask -TaskName 'fabraik-ci-job' -Action $action -Trigger $trigger -Settings $settings -User 'ci' -Password $ciPassword -RunLevel Limited | Out-Null

        # Nobody signs in to this machine again: every administrator gets a password nobody keeps.
        $administrators = Get-AdministratorSid
        foreach ($user in Get-LocalUser | Where-Object { $administrators -contains $_.SID.Value }) {
            Set-LocalUser -SID $user.SID -Password (ConvertTo-SecureString (New-RandomPassword) -AsPlainText -Force)
        }
        Set-ItemProperty -Path $winlogon -Name 'AutoAdminLogon' -Value '0'
        foreach ($name in 'DefaultPassword', 'AutoLogonCount') {
            if ((Get-Item -Path $winlogon).GetValueNames() -contains $name) { Remove-ItemProperty -Path $winlogon -Name $name }
        }

        # Every job boots this same disk, so what Windows does once after a first boot is left to finish here.
        Start-Sleep -Seconds 1200
        $provisioned = $true
    } catch {
        Write-Host "provisioning stopped: $_"
    }

    Test-Machine 'Windows build with update revision' {
        $windows = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
        if (-not $windows.CurrentBuild -or $null -eq $windows.UBR) { throw 'the build number cannot be read' }
        "$($windows.CurrentBuild).$($windows.UBR)"
    }
    Test-Machine 'Windows PowerShell 5.1' {
        $found = & powershell.exe -NoProfile -Command '$PSVersionTable.PSVersion.ToString()'
        if ($found -notlike '5.1.*') { throw "found $found" }
        $found
    }
    Test-Machine "PowerShell $pwshVersion" {
        $found = & $pwsh -NoProfile -Command '$PSVersionTable.PSVersion.ToString()'
        if ($found -ne $pwshVersion) { throw "found $found" }
        $found
    }
    Test-Machine 'Git version' {
        $found = & 'C:\Program Files\Git\cmd\git.exe' --version
        if ($found -ne 'git version 2.56.0.windows.2') { throw "found $found" }
        $found
    }
    Test-Machine 'Git\cmd on the machine path with git.exe and no sh.exe' {
        $folder = 'C:\Program Files\Git\cmd'
        if ((Get-MachinePathFolder | ForEach-Object { $_.TrimEnd('\') }) -notcontains $folder) { throw 'it is not on the machine path' }
        if (-not (Test-Path "$folder\git.exe")) { throw 'git.exe is missing' }
        if (Test-Path "$folder\sh.exe") { throw 'sh.exe is present' }
        $folder
    }
    Test-Machine 'Git usr\bin\sh.exe present' {
        $file = 'C:\Program Files\Git\usr\bin\sh.exe'
        if (-not (Test-Path $file)) { throw 'it is missing' }
        $file
    }
    Test-Machine 'first bash on the machine path is Git Bash' {
        $first = Get-MachinePathFolder | Where-Object { Test-Path (Join-Path $_ 'bash.exe') } | Select-Object -First 1
        if ("$first".TrimEnd('\') -ne 'C:\Program Files\Git\bin') { throw "the first bash.exe is in '$first'" }
        Join-Path $first 'bash.exe'
    }
    Test-Machine "Actions runner $runnerVersion" {
        $found = & 'C:\actions-runner\bin\Runner.Listener.exe' --version
        if ($found -ne $runnerVersion) { throw "found $found" }
        $found
    }
    Test-Machine "Node $nodeVersion in the tool cache and not on the machine path" {
        if (-not (Test-Path "$toolCache\x64\node.exe")) { throw 'node.exe is missing from the tool cache' }
        if (-not (Test-Path "$toolCache\x64.complete")) { throw 'the marker file is missing' }
        $onPath = Get-MachinePathFolder | Where-Object { Test-Path (Join-Path $_ 'node.exe') }
        if ($onPath) { throw "node.exe is on the machine path in $onPath" }
        "$toolCache\x64"
    }
    Test-Machine 'Remote Desktop off' {
        if ((Get-ItemProperty -Path $terminalServer).fDenyTSConnections -ne 1) { throw 'connections are allowed' }
        'connections denied'
    }
    Test-Machine 'time zone is UTC' {
        $zone = (Get-TimeZone).Id
        if ($zone -ne 'UTC') { throw "it is $zone" }
        $zone
    }
    Test-Machine 'ci present and not an administrator' {
        $ci = (Get-LocalUser -Name 'ci').SID.Value
        if ((Get-AdministratorSid) -contains $ci) { throw 'ci is a member of Administrators' }
        $ci
    }
    Test-Machine 'ci may log on as a batch job' {
        $ci = (Get-LocalUser -Name 'ci').SID.Value
        if (@(Get-UserRightHolder 'SeBatchLogonRight') -notcontains $ci) { throw 'the right is not granted' }
        if (@(Get-UserRightHolder 'SeDenyBatchLogonRight') -contains $ci) { throw 'the right is denied' }
        'granted, not denied'
    }
    Test-Machine 'the startup task runs as ci' {
        $user = (Get-ScheduledTask -TaskName 'fabraik-ci-job').Principal.UserId
        $sid = ([System.Security.Principal.NTAccount]$user).Translate([System.Security.Principal.SecurityIdentifier]).Value
        if ($sid -ne (Get-LocalUser -Name 'ci').SID.Value) { throw "it runs as $user" }
        $user
    }
    Test-Machine 'automatic logon absent' {
        if ((Get-ItemProperty -Path $winlogon).AutoAdminLogon -eq '1') { throw 'automatic logon is on' }
        if ((Get-Item -Path $winlogon).GetValueNames() -contains 'DefaultPassword') { throw 'a stored password remains' }
        'off, no stored password'
    }

    $ready = $provisioned -and $failedChecks -eq 0
} finally {
    try {
        Stop-Transcript | Out-Null
        # Written after the transcript closes, so that it is the last line of the log.
        if ($ready) { Add-Content -Path $log -Value 'provision complete' }
        Copy-Item -Path $log -Destination '\\host.lan\Data\provision.log'
    } finally {
        shutdown.exe /s /f /t 0
    }
}
