$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$androidDir = $PSScriptRoot
$buildDir = Join-Path $androidDir 'build'
$outDir = Join-Path $androidDir 'dist'
if ($env:AQW_APK_OUTPUT_DIR) { $outDir = [IO.Path]::GetFullPath($env:AQW_APK_OUTPUT_DIR) }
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
try {
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$buildDir\dex\classes.dex", 'classes.dex', 'Optimal') | Out-Null
  $assetsRoot = (Resolve-Path "$androidDir\assets").Path
  Get-ChildItem -Recurse -File -Path $assetsRoot | ForEach-Object {
    $rel = $_.FullName.Substring($assetsRoot.Length + 1).Replace([char]92, [char]47)
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, "assets/$rel", 'Optimal') | Out-Null
  }
} finally { $zip.Dispose() }

$aligned = "$buildDir\base.aligned.apk"
& $zipalign -f -P 16 4 "$buildDir\base.unsigned.apk" $aligned
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$signingArgs = @()
if ($env:AQW_APK_KEYSTORE) {
  $ks = (Resolve-Path -LiteralPath $env:AQW_APK_KEYSTORE).Path
  $signingArgs = @('--ks', $ks)
  if ($env:AQW_APK_KEY_ALIAS) { $signingArgs += @('--ks-key-alias', $env:AQW_APK_KEY_ALIAS) }
  if ($env:AQW_APK_STORE_PASSWORD) { $signingArgs += @('--ks-pass', 'env:AQW_APK_STORE_PASSWORD') }
  if ($env:AQW_APK_KEY_PASSWORD) { $signingArgs += @('--key-pass', 'env:AQW_APK_KEY_PASSWORD') }
} else {
  $ks = Join-Path $androidDir 'debug.keystore'
  if (-not (Test-Path $ks)) {
    Write-Host 'Creating a local development signer. Keep this keystore for Android updates.'
    & keytool -genkeypair -v -keystore $ks -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=AQWBotPanel,O=Local,C=ID'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }
  $signingArgs = @('--ks', $ks, '--ks-key-alias', 'androiddebugkey', '--ks-pass', 'pass:android', '--key-pass', 'pass:android')
}

$finalApk = Join-Path $outDir 'AQWBotPanel.apk'
& $apksigner sign @signingArgs --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false --out $finalApk $aligned
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$verification = & $apksigner verify --verbose $finalApk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$verification | Write-Host
if (-not ($verification -match 'APK Signature Scheme v2\): true') -or
    -not ($verification -match 'APK Signature Scheme v3\): true')) {
  throw 'APK must verify with both v2 and v3 signatures.'
}
& $zipalign -c -P 16 4 $finalApk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$signed = [System.IO.Compression.ZipFile]::OpenRead($finalApk)
try {
  $entries = @($signed.Entries.FullName)
  if ($entries | Where-Object { $_.Contains([char]92) }) { throw 'Unexpected backslash in APK entry path.' }
  $expectedAssets = @(Get-ChildItem -Recurse -File -Path $assetsRoot | ForEach-Object {
    'assets/' + $_.FullName.Substring($assetsRoot.Length + 1).Replace([char]92, [char]47)
  })
  foreach ($required in @('assets/www/index.html', 'assets/seed/scripts.json', 'assets/seed/servers.json',
      'assets/seed/factions.json', 'assets/seed/categories.json') + $expectedAssets) {
    if ($entries -cnotcontains $required) { throw "Missing APK entry: $required" }
  }
} finally { $signed.Dispose() }

$manifestNs = 'http://schemas.android.com/apk/res/android'
[xml]$manifestXml = Get-Content -Raw (Join-Path $androidDir 'AndroidManifest.xml')
$metadata = [ordered]@{
  versionCode = [int]$manifestXml.DocumentElement.GetAttribute('versionCode', $manifestNs)
  versionName = $manifestXml.DocumentElement.GetAttribute('versionName', $manifestNs)
  asset = 'AQWBotPanel.apk'
  sha256 = (Get-FileHash -LiteralPath $finalApk -Algorithm SHA256).Hash.ToLowerInvariant()
}
$metadataPath = Join-Path $outDir 'android-update.json'
[IO.File]::WriteAllText($metadataPath, ($metadata | ConvertTo-Json -Compress))
$info = Get-Item -LiteralPath $finalApk
Write-Host ("APK_BUILT_OK: " + $finalApk + " (" + [math]::Round($info.Length / 1MB, 2) + " MB)")
