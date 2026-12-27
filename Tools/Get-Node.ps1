$ErrorActionPreference = 'Stop'
$root = Join-Path (Split-Path $PSScriptRoot) 'runtime\node'
$version = 'v24.22.3'
$name = "node-$version-win-x64"
$url = "https://nodejs.org/dist/$version"
$work = Join-Path $env:TEMP ('claw-node-' + [guid]::NewGuid().ToString('N'))
New-Item $work -ItemType Directory | Out-Null
$zip = Join-Path $work "$name.zip"
Invoke-WebRequest -UseBasicParsing "$url/SHASUMS256.txt" -OutFile (Join-Path $work 'checksums.txt')
$hash = (Get-Content (Join-Path $work 'checksums.txt') | Where-Object { $_.EndsWith("  $name.zip") }) -split '\s+'
if ($hash[0] -notmatch '^[0-9a-f]{64}$') { throw 'Missing Node release checksum' }
Invoke-WebRequest -UseBasicParsing "$url/$name.zip" -OutFile $zip
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash[0]) { throw 'Node archive checksum mismatch' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
 foreach ($file in 'node.exe','LICENSE') {
   [IO.Compression.ZipFileExtensions]::ExtractToFile($archive.GetEntry("$name/$file"),(Join-Path $work $file))
 }
} finally { $archive.Dispose() }
$signature = Get-AuthenticodeSignature (Join-Path $work 'node.exe')
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'OpenJS Foundation|Node.js Foundation') { throw "Invalid publisher for Node executable $($signature.Status) $($signature.SignerCertificate.Subject)" }
New-Item $root -ItemType Directory -Force | Out-Null
foreach ($file in 'node.exe','LICENSE') { Copy-Item -LiteralPath (Join-Path $work $file) -Destination $root -Force }
Write-Output "Node $version $($signature.Status), ZIP SHA256 $($hash[0])"