[CmdletBinding()]
param([string]$Build)
$ErrorActionPreference='Stop'
$dist=Join-Path (Split-Path $PSScriptRoot) 'Dist'
if (!$Build) {
  $Build=Get-ChildItem -LiteralPath $dist -Directory | Where-Object {$_.Name -match '^\d{8}-\d{6}$' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'Clawtillery-Win64.zip'))} | Sort-Object Name -Descending | Select-Object -ExpandProperty Name -First 1
}
if ($Build -notmatch '^\d{8}-\d{6}$') {throw 'No finished build found.'}
$folder=Join-Path $dist $Build
$root=Join-Path $dist 'Aktuell'
$dest=Join-Path $root 'Clawtillery'
$zip=Join-Path $folder 'Clawtillery-Win64.zip'
if(!(Test-Path -LiteralPath $zip -PathType Leaf)){throw 'Build not ready.'}
if(!(Test-Path -LiteralPath $root)){New-Item $root -ItemType Directory | Out-Null}
if((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected link at destination.'}
if (Get-Process -Name 'ClawtilleryUE','ClawtilleryUE-Win64-Shipping','ClawGuard','node' -ErrorAction SilentlyContinue | Where-Object {$_.Path -and $_.Path.StartsWith(($dest+'\'),[StringComparison]::OrdinalIgnoreCase)}){throw 'Close the running game and wait for the local server and Tailscale guard to finish.'}
$id=[guid]::NewGuid().ToString('N')
$stage=Join-Path $root "Staging-$id"
$backup=Join-Path $root "Vorher-$id"
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::ExtractToDirectory($zip,$stage)
$new=Join-Path $stage 'Clawtillery'
foreach($file in 'ClawtilleryUE.exe','ClawtilleryUE\Binaries\Win64\ClawtilleryUE-Win64-Shipping.exe','ClawtilleryUE\runtime\ClawGuard.exe','ClawtilleryUE\runtime\Room.cjs'){
 if(!(Test-Path -LiteralPath (Join-Path $new $file) -PathType Leaf)){throw 'Incomplete game files.'}
}
$profile='Clawtillery.json'
if(Test-Path -LiteralPath $dest){
 if((Get-Item -LiteralPath $dest).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected game link.'}
 if(!(Test-Path -LiteralPath "$dest\ClawtilleryUE.exe")){throw 'Unknown destination.'}
 if(Test-Path -LiteralPath "$dest\$profile" -PathType Leaf){Copy-Item -LiteralPath "$dest\$profile" -Destination $new}
 [IO.Directory]::Move($dest,$backup)
} elseif (Test-Path -LiteralPath "$folder\Clawtillery\$profile" -PathType Leaf) {
 Copy-Item -LiteralPath "$folder\Clawtillery\$profile" -Destination $new
}
try { [IO.Directory]::Move($new,$dest) }
catch {
 if((Test-Path -LiteralPath $backup) -and !(Test-Path -LiteralPath $dest)){[IO.Directory]::Move($backup,$dest)}
 throw
}
if(!(Get-ChildItem -LiteralPath $stage -Force)){[IO.Directory]::Delete($stage,$false)}
Write-Output "Installed $Build at $dest"
if(Test-Path -LiteralPath $backup){Write-Output "Previous version saved in $backup"}
