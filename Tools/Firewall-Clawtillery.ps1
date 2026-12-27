[CmdletBinding()]
param([switch]$CheckOnly)
# Optional setup run manually by the host. Never invoked by the game or its updater.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$relative = 'Dist\Aktuell\Clawtillery\ClawtilleryUE\Binaries\Win64\ClawtilleryUE-Win64-Shipping.exe'
$program = [IO.Path]::GetFullPath((Join-Path $root $relative))
$ruleName = 'ClawtilleryUE-DirectInbound-0'
if (!(Test-Path -LiteralPath $program -PathType Leaf)) { throw "Spiel fehlt in $relative" }
if ((Get-Item -LiteralPath $program).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'Unerwartete Verknuepfung statt Spieldatei.'
}
if ($CheckOnly) {
    [PSCustomObject]@{ Name=$ruleName; Program=$program; Direction='Inbound'; Action='Block'; Profile='Any' }
    return
}

$current = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (!$current.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $child = Start-Process -Verb RunAs -FilePath $shell -WindowStyle Hidden -WorkingDirectory (Join-Path $env:SystemRoot 'System32') -PassThru -Wait -ArgumentList @('-NoProfile','-NonInteractive','-File',('"' + $PSCommandPath + '"'))
    exit $child.ExitCode
}

Import-Module -Name (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\Modules\NetSecurity\NetSecurity.psd1')
function Assert-ClawtilleryRule([string]$Store) {
    $rules = @(Get-NetFirewallRule -Name $ruleName -PolicyStore $Store)
    if ($rules.Count -ne 1 -or $rules[0].Enabled -ne 'True' -or
        $rules[0].Direction -ne 'Inbound' -or $rules[0].Action -ne 'Block' -or
        $rules[0].Profile -ne 'Any' -or ($rules[0] | Get-NetFirewallApplicationFilter).Program -ne $program -or
        ($rules[0] | Get-NetFirewallPortFilter).Protocol -ne 'Any') {
        throw 'Regel fehlt oder hat andere Einstellungen. Fremde Regeln bleiben unveraendert.'
    }
}
if (!(Get-NetFirewallRule -Name $ruleName -PolicyStore PersistentStore -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -Name $ruleName -DisplayName 'Clawtillery UE - kein direkter Eingang 0' -Program $program -Enabled True -Profile Any -Direction Inbound -Action Block -Protocol Any -PolicyStore PersistentStore | Out-Null
}
Assert-ClawtilleryRule 'PersistentStore'
Assert-ClawtilleryRule 'ActiveStore'
