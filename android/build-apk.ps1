$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$androidDir = Join-Path $root 'android'
$buildDir = Join-Path $androidDir 'build'
$outDir = Join-Path $androidDir 'out'
$sdk = $env:ANDROID_HOME
if (-not $sdk) { $sdk = "$env:LOCALAPPDATA\Android\Sdk" }
$bt = Join-Path $sdk 'build-tools\35.0.0'
$zipalign = Join-Path $bt 'zipalign.exe'
$apksigner = Join-Path $bt 'apksigner.bat'

$jdk21 = (Get-ChildItem 'C:\Program Files\Microsoft\jdk-21*' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName)
if (-not $jdk21 -and $env:JAVA_HOME_21) { $jdk21 = $env:JAVA_HOME_21 }
if (-not $jdk21) { throw 'JDK 21 diperlukan untuk build .NET Android. Instal Microsoft.OpenJDK.21.' }

foreach ($tool in @($zipalign, $apksigner)) {
  if (-not (Test-Path $tool)) { throw "Android SDK tool missing: $tool" }
}

Set-Location $root
Write-Host '[1/5] Building web UI bundle...'
& npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host '[2/5] Exporting Android database seed and web assets...'
& node (Join-Path $androidDir 'export-seed.mjs')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (Test-Path $buildDir) { Remove-Item -Recurse -Force $buildDir }
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$wwwDir = Join-Path $androidDir 'assets\www'
if (Test-Path $wwwDir) { Remove-Item -Recurse -Force $wwwDir }
Copy-Item -Recurse -Force (Join-Path $root 'dist') $wwwDir

Write-Host '[3/5] Compiling Java, Akiwek.Core, AkiwekRunner (Roslyn) & .NET CoreCLR Android APK...'
$csproj = Join-Path $root 'akiwek-runner\src\AkiwekRunner.Android\AkiwekRunner.Android.csproj'
& dotnet build $csproj -c Release -t:PackageForAndroid `
  "-p:AndroidSdkDirectory=$sdk" `
  "-p:JavaSdkDirectory=$jdk21" `
  '-p:AndroidCreatePackagePerAbi=false'
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$binRelease = Join-Path $root 'akiwek-runner\src\AkiwekRunner.Android\bin\Release\net11.0-android'
$unsignedApk = Get-ChildItem -Path $binRelease -Filter '*Unsigned*.apk' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
if (-not $unsignedApk) {
  $unsignedApk = Get-ChildItem -Path (Join-Path $root 'akiwek-runner\src\AkiwekRunner.Android\obj\Release\net11.0-android\android\bin') -Filter '*.apk' | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $unsignedApk -or -not (Test-Path $unsignedApk)) { throw 'Unsigned APK output dari .NET Android tidak ditemukan.' }

Write-Host '[4/5] Aligning and signing final APK (v2 + v3)...'
New-Item -ItemType Directory -Force -Path $buildDir | Out-Null
$aligned = Join-Path $buildDir 'base.aligned.apk'
& $zipalign -f -P 16 4 $unsignedApk $aligned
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

Write-Host '[5/5] Verifying signature, alignment, and required assets...'
$verification = & $apksigner verify --verbose $finalApk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$verification | Write-Host
if (-not ($verification -match 'APK Signature Scheme v2\): true') -or
    -not ($verification -match 'APK Signature Scheme v3\): true')) {
  throw 'APK must verify with both v2 and v3 signatures.'
}
& $zipalign -c -P 16 4 $finalApk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Add-Type -AssemblyName System.IO.Compression.FileSystem
$assetsRoot = (Resolve-Path "$androidDir\assets").Path
$signed = [System.IO.Compression.ZipFile]::OpenRead($finalApk)
try {
  $entries = @($signed.Entries.FullName)
  if ($entries | Where-Object { $_.Contains([char]92) }) { throw 'Unexpected backslash in APK entry path.' }
  $expectedAssets = @(Get-ChildItem -Recurse -File -Path $assetsRoot | ForEach-Object {
    'assets/' + $_.FullName.Substring($assetsRoot.Length + 1).Replace([char]92, [char]47)
  })
  foreach ($required in @('assets/www/index.html', 'assets/seed/scripts.json', 'assets/seed/servers.json',
      'assets/seed/factions.json', 'assets/seed/categories.json', 'assets/akiwek/Scripts/CoreBots.cs') + $expectedAssets) {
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
