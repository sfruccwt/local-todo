param([string]$JdkBin, [string]$AndroidSdk)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$workspace = Split-Path $root -Parent
$jdkConfig = Join-Path $workspace 'text-bridge/run/build.local.ps1'
if ($JdkBin) {
    $jdk = $JdkBin
} elseif (Test-Path -LiteralPath $jdkConfig -PathType Leaf) {
    . $jdkConfig
} elseif ($env:JAVA_HOME) {
    $jdk = Join-Path $env:JAVA_HOME 'bin'
} else {
    throw '请设置 JAVA_HOME 或通过 -JdkBin 指定 JDK 17 的 bin 目录'
}

$workspaceSdk = Join-Path $workspace 'text-bridge/runtime/sdk'
$sdkRoot = if ($AndroidSdk) { $AndroidSdk } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { $env:ANDROID_HOME }
if (-not $AndroidSdk -and (Test-Path -LiteralPath (Join-Path $workspaceSdk 'android-34/android.jar') -PathType Leaf)) {
    $tools = Join-Path $workspaceSdk 'android-14'
    $platform = Join-Path $workspaceSdk 'android-34/android.jar'
} elseif ($sdkRoot) {
    $tools = Join-Path $sdkRoot 'build-tools/34.0.0'
    $platform = Join-Path $sdkRoot 'platforms/android-34/android.jar'
} else {
    throw '请设置 ANDROID_SDK_ROOT 或通过 -AndroidSdk 指定 Android SDK 目录'
}
foreach ($dependency in @("$jdk/javac.exe", "$tools/aapt2.exe", "$tools/lib/d8.jar", $platform)) {
    if (-not (Test-Path -LiteralPath $dependency -PathType Leaf)) { throw "缺少构建工具：$dependency" }
}
$src = Join-Path $root 'src'
$output = Join-Path $root 'output/build'
$signing = Join-Path $root 'runtime/signing'
$tempRoot = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path
$work = Join-Path $tempRoot ('local-todo-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $output, $signing, "$work/classes", "$work/dex", "$work/generated" | Out-Null

function Check-Build([string]$step) {
    if ($LASTEXITCODE -ne 0) { throw "$step failed with exit code $LASTEXITCODE" }
}

try {
    & "$tools/aapt2.exe" compile --dir "$src/res" -o "$work/resources.zip"
    Check-Build 'Resources'
    & "$tools/aapt2.exe" link --manifest "$src/AndroidManifest.xml" -I $platform -A "$src/assets" --java "$work/generated" -o "$work/unsigned.apk" "$work/resources.zip"
    Check-Build 'APK assets'
    $sources = @(Get-ChildItem "$src/java", "$work/generated" -Recurse -Filter '*.java' | ForEach-Object FullName)
    & "$jdk/javac.exe" -encoding UTF-8 -source 8 -target 8 -classpath $platform -d "$work/classes" @sources
    Check-Build 'Java'
    & "$jdk/jar.exe" cf "$work/classes.jar" -C "$work/classes" .
    Check-Build 'Class archive'
    & "$jdk/java.exe" -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --lib $platform --output "$work/dex" "$work/classes.jar"
    Check-Build 'DEX'
    & "$jdk/jar.exe" uf "$work/unsigned.apk" -C "$work/dex" classes.dex
    Check-Build 'APK assembly'
    & "$tools/zipalign.exe" -f 4 "$work/unsigned.apk" "$work/aligned.apk"
    Check-Build 'APK alignment'

    $key = Join-Path $signing 'local.jks'
    if (-not (Test-Path -LiteralPath $key -PathType Leaf)) {
        & "$jdk/keytool.exe" -genkeypair -keystore $key -storepass android -keypass android -alias local -dname 'CN=Local Todo' -keyalg RSA -keysize 2048 -validity 10000 -noprompt
        Check-Build 'Local signing key'
    }
    $version = ([xml](Get-Content -LiteralPath "$src/AndroidManifest.xml" -Raw -Encoding UTF8)).DocumentElement.GetAttribute('versionName', 'http://schemas.android.com/apk/res/android')
    $filename = "local-todo-$version.apk"
    & "$jdk/java.exe" -jar "$tools/lib/apksigner.jar" sign --ks $key --ks-key-alias local --ks-pass pass:android --key-pass pass:android --out "$work/$filename" "$work/aligned.apk"
    Check-Build 'APK signing'
    & "$jdk/java.exe" -jar "$tools/lib/apksigner.jar" verify "$work/$filename"
    Check-Build 'APK verification'
    $apk = Join-Path $output $filename
    Copy-Item -LiteralPath "$work/$filename" -Destination $apk
    Write-Output $apk
} finally {
    $target = (Resolve-Path -LiteralPath $work).Path
    if ((Split-Path -LiteralPath $target) -eq $tempRoot -and $target -eq $work) {
        Remove-Item -LiteralPath $target -Recurse -Force
    }
}
