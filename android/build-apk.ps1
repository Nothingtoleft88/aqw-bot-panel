$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$androidDir = $PSScriptRoot
$buildDir = Join-Path $androidDir 'build'
$outDir = Join-Path $androidDir 'dist'
$sdk = $env:ANDROID_HOME
if (-not $sdk) { $sdk = "$env:LOCALAPPDATA\Android\Sdk" }
$platformJar = Join-Path $sdk 'platforms\android-35\android.jar'
$bt = Join-Path $sdk 'build-tools\35.0.0'
$aapt2 = Join-Path $bt 'aapt2.exe'
$d8 = Join-Path $bt 'd8.bat'
$zipalign = Join-Path $bt 'zipalign.exe'
$apksigner = Join-Path $bt 'apksigner.bat'

Write-Host '[1/6] Building web bundle (dist/)...'
Push-Location $root
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
node android/export-seed.mjs
if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
Pop-Location

Write-Host '[2/6] Cleaning build directory...'
if (Test-Path $buildDir) { Remove-Item -Recurse -Force $buildDir }
New-Item -ItemType Directory -Force -Path "$buildDir\res", "$buildDir\gen", "$buildDir\classes", "$buildDir\dex", $outDir | Out-Null

Write-Host '[3/6] Compiling resources with aapt2...'
& $aapt2 compile --dir "$androidDir\res" -o "$buildDir\res\compiled.zip"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& $aapt2 link `
  -I $platformJar `
  --manifest "$androidDir\AndroidManifest.xml" `
  --java "$buildDir\gen" `
  --auto-add-overlay `
  -o "$buildDir\base.unsigned.apk" `
  "$buildDir\res\compiled.zip"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[4/6] Compiling Java sources (JDK 17 -> bytecode 11)...'
$javaFiles = @(Get-ChildItem -Recurse -Path "$androidDir\src", "$buildDir\gen" -Filter '*.java' | Select-Object -ExpandProperty FullName)
& javac --release 11 -encoding UTF-8 -cp $platformJar -d "$buildDir\classes" @javaFiles
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[5/6] Dexing with d8...'
$classFiles = @(Get-ChildItem -Recurse -Path "$buildDir\classes" -Filter '*.class' | Select-Object -ExpandProperty FullName)
& $d8 --min-api 26 --lib $platformJar --output "$buildDir\dex" @classFiles
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[6/6] Packaging (with POSIX forward-slash asset paths), zipaligning, and signing APK...'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open("$buildDir\base.unsigned.apk", 'Update')
[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$buildDir\dex\classes.dex", 'classes.dex', 'Optimal') | Out-Null
$assetsRoot = (Resolve-Path "$androidDir\assets").Path
Get-ChildItem -Recurse -File -Path $assetsRoot | ForEach-Object {
  $rel = $_.FullName.Substring($assetsRoot.Length).TrimStart('\', '/') -replace '\\', '/'
  $entryName = "assets/$rel"
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entryName, 'Optimal') | Out-Null
}
$zip.Dispose()

$aligned = "$buildDir\base.aligned.apk"
& $zipalign -f -p 4 "$buildDir\base.unsigned.apk" $aligned
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$ks = Join-Path $androidDir 'debug.keystore'
if (-not (Test-Path $ks)) {
  & keytool -genkeypair -v -keystore $ks -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=AQWBotPanel,O=Local,C=ID'
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

$finalApk = Join-Path $outDir 'AQWBotPanel.apk'
& $apksigner sign --ks $ks --ks-pass pass:android --key-pass pass:android --out $finalApk $aligned
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& $apksigner verify --verbose $finalApk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$info = Get-Item $finalApk
Write-Host ("APK_BUILT_OK: " + $finalApk + " (" + [math]::Round($info.Length / 1MB, 2) + " MB)")
