# Windows CNG keeps the private key in the build account. Never auto-generate
# a replacement: previously shipped clients would not trust it.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Pack,[Parameter(Mandatory)][ValidatePattern('^20\d{6}-\d{6}$')][string]$Release)
$ErrorActionPreference='Stop'
$Pack=(Resolve-Path -LiteralPath $Pack).Path
$Node=Join-Path (Split-Path $PSScriptRoot) 'runtime\node\node.exe'
$Path=Join-Path $Pack 'Clawtillery.release'
$Draft=Join-Path (Split-Path $Pack) ('files-'+[guid]::NewGuid().ToString('N')+'.json')
if(Test-Path -LiteralPath $Path){throw 'Kein neuer Build'}
$Key=[Security.Cryptography.CngKey]::Open('Clawtillery.Portable.Release.1')
$Rsa=[Security.Cryptography.RSACng]::new($Key)
try {
 & $Node --no-addons (Join-Path $PSScriptRoot 'ReleaseFiles.cjs') $Pack $Release $Draft
 if($LASTEXITCODE){throw 'Dateiliste unvollständig.'}
 $Bytes=[IO.File]::ReadAllBytes($Draft)
 $Proof=$Rsa.SignData($Bytes,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pss)
 $Envelope=@{data=[Convert]::ToBase64String($Bytes);signature=[Convert]::ToBase64String($Proof)}|ConvertTo-Json -Compress
 [IO.File]::WriteAllText($Path,$Envelope,[Text.UTF8Encoding]::new($false))
 & $Node --no-addons -e 'const p=process.argv[1], r=require(process.argv[2]), a=r.readLocal(p); if(!a||a.release!==process.argv[3])throw Error(); r.validate(p,a).then(()=>console.log(a.files.length, a.blocks.length, a.release));' $Pack (Join-Path $Pack 'ClawtilleryUE\runtime\Release.cjs') $Release
 if($LASTEXITCODE){throw 'Prüfung der Signatur oder der Spieldateien fehlgeschlagen.'}
}finally{
 $Rsa.Dispose();$Key.Dispose()
 if(Test-Path -LiteralPath $Draft){[IO.File]::Delete($Draft)}
}
