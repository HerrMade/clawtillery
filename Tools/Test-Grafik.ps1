# Windows, portable build. The probe never reads or writes Clawtillery.json.
[CmdletBinding()]
param(
 [Parameter(Mandatory)][string]$Spielordner,
 [switch]$MitTon,
 [switch]$DreiExplosionen,
 [int]$Startwert=476,
 [ValidateRange(1,10)][int]$Laeufe=3,
 [ValidateRange(5,180)][int]$Sekunden=60,
 [ValidateSet('Low','Mittel','Ultra')][string]$Stufe='Low',
 [ValidateSet('tavern','winter','pirates','backyard','market','orbit','harbor','lounge','kitchen','bath','rooftops','aquarium','abbey','hirnsdorf','graz','schloss','weedshop','casa','hdorf','b54','tankstelle')]
 [string[]]$Karten=@('tavern','winter','pirates','backyard','market','orbit','harbor','lounge','kitchen','bath','rooftops','aquarium','abbey','hirnsdorf','graz','schloss','weedshop','casa','hdorf','b54','tankstelle')
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath $Spielordner).Path
$exe=Join-Path $root 'ClawtilleryUE\Binaries\Win64\ClawtilleryUE-Win64-Shipping.exe'
if(!(Test-Path -LiteralPath $exe -PathType Leaf)){throw 'Der Ordner muss ClawtilleryUE.exe und das vollständige entpackte Spiel enthalten.'}
$report=Join-Path ([IO.Path]::GetTempPath()) ('Clawtillery-Bildtest-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $report|Out-Null
Write-Host "Lokaler Messordner $report"
$mode=if($Stufe -eq 'Low'){'-ClawLow -noraytracing -ResX=1920 -ResY=1080'}elseif($Stufe -eq 'Mittel'){'-ClawMedium -ResX=2560 -ResY=1440'}else{'-ClawUltra -ResX=3840 -ResY=2160'}
$audio=if($MitTon){'-ClawProbeVoice -ClawVoice=defamily -AudioMixer'}else{'-NoSound'}
$node=Join-Path $root 'ClawtilleryUE\runtime\node\node.exe'
$reader=Join-Path $PSScriptRoot 'Bildlauf77.cjs'
$checks=@()
if($MitTon){$checks+='--sound';$checks+='--mix'}
if($DreiExplosionen){$checks+='--strict3'}
for($r=0;$r -lt $Laeufe;$r++){
 for($m=0;$m -lt $Karten.Count;$m++){
   $id=$Karten[($m+5*$r)%$Karten.Count]
   $dir=Join-Path $report "$Stufe-$id-$r"
   $flags="-ClawProbe -ClawPixels -ClawReviewStats -ClawFrameCsv -ClawMeasureStart -ClawAllowFinish -ClawSeconds=$Sekunden -ClawMap=$id -ClawBots=4 -ClawSeed=$Startwert -unattended $audio -nosplash -RenderOffscreen -windowed -ForceRes $mode "+'"-UserDir='+$dir+'"'
   $p=Start-Process -FilePath $exe -WindowStyle Hidden -WorkingDirectory $root -ArgumentList $flags -PassThru
   try{
    $null=$p.Handle
    if(!$p.WaitForExit(90000+3500*$Sekunden)){throw "Zeitgrenze auf $id"}
    if($p.ExitCode -ne 42){throw "Spieltest auf $id fehlgeschlagen ($($p.ExitCode))"}
   }finally{
    if(!$p.HasExited){$p.Kill();$null=$p.WaitForExit(6000)}
    $p.Dispose()
   }
   $txt=Get-Content -LiteralPath "$dir\Saved\ClawProbeStats.txt" -Raw
   if($txt -notmatch 'p50 ([\d.]+), p95 ([\d.]+), p99 ([\d.]+), p99.9 ([\d.]+)'){throw "Fehlende Statistik auf $id"}
   $line=[ordered]@{Karte=$id;Lauf=$r+1;Stufe=$Stufe;p50=$Matches[1];p95=$Matches[2];p99=$Matches[3];p999=$Matches[4]}
   foreach($v in @(@('fps','Average fps: ([\d.]+)'),@('max_ms','Slowest frame: ([\d.]+)'),@('ueber50','Hitches over 50 ms: (\d+)'),@('Zuege','Completed turns: (\d+)'))){
    if($txt -match $v[1]){$line[$v[0]]=$Matches[1]}else{throw "Fehlender Wert $($v[0])"}
   }
   $row=& $node --no-addons $reader "$dir\Saved" @checks
   $status=$LASTEXITCODE
   $row|Set-Content -LiteralPath "$dir\Bildlauf.json" -Encoding UTF8
   $measure=$row|ConvertFrom-Json
   if($status -ne 0){throw "Messlücke auf $id. $($measure.gaps -join ', ')"}
   foreach($key in 'gpu','cpu','driver','width','height','seed','focus','sound','voice','picture_s','input_s','lines_heard','music_starts','effect_starts','air_starts','voice_worker_max_ms','sound_s'){$line[$key]=$measure.info.$key}
   $line['sim_p99_ms']=$measure.responseP99
   $line['stand_p99_ms']=$measure.stateP99
   $line['sprache_max_ms']=$measure.speech.max
   $line['nach_start_p99_ms']=$measure.play.p99
   $line['bis_dritter_knall_ms']=$measure.first.max
   $line['verloren_ms']=$measure.lostMs
   [pscustomobject]$line|Export-Csv -LiteralPath "$report\Bildzeiten.csv" -NoTypeInformation -Encoding UTF8 -Append
   [pscustomobject]$line
 }
}