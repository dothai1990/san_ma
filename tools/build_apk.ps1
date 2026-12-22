# Build the signed TWA APK. Usage: .\build_apk.ps1 -Url https://user.github.io/san-ma/game/ [-Out D:\path\san-ma.apk]
# Sets tool paths for this process only (no PATH/registry changes). Full log goes to a file.
param(
    [string]$Url,
    [switch]$Standalone,       # game bundled, runs in the app's own WebView (light mode) - the default way to build
    [switch]$StandaloneChrome, # older variant: bundled game + local server + Chrome (WebXR)
    [string]$Out,
    [string]$Package,
    [switch]$AllowLocal,
    [int]$VersionCode,
    [string]$VersionName
)

$ErrorActionPreference = "Stop"
# -AllowLocal: test build for http://localhost via `adb reverse` (Chrome treats localhost as secure; TWA falls back to a Custom Tab)
$okLocal = $AllowLocal -and ($Url -match '^http://(localhost|127\.0\.0\.1)(:\d+)?/')
$Bundled = $Standalone -or $StandaloneChrome
if ($Bundled -and $Url) { throw "-Standalone / -StandaloneChrome do not take -Url" }
if ($Standalone -and $StandaloneChrome) { throw "Use either -Standalone or -StandaloneChrome" }
if (-not $Bundled -and -not $Url) { throw "Give -Url https://... or use -Standalone" }
if (-not $Bundled -and ($Url -notmatch '^https://') -and -not $okLocal) { throw "Url must start with https:// (TWA requires HTTPS); use -AllowLocal for http://localhost test builds" }

$Repo    = Split-Path -Parent $PSScriptRoot
$Twa     = Join-Path $Repo "android-twa"
$Tools   = "D:\Users\thaidv\tools\android"
if (-not $Out) { $Out = Join-Path $Repo "dist\san-ma.apk" }
$Log     = Join-Path $Repo "dist\build_apk.log"
New-Item -ItemType Directory -Force (Split-Path -Parent $Out) | Out-Null

$env:JAVA_HOME         = Join-Path $Tools "jdk-17"
$env:ANDROID_HOME      = Join-Path $Tools "sdk"
$env:ANDROID_SDK_ROOT  = $env:ANDROID_HOME
$env:ANDROID_USER_HOME = Join-Path $Tools "android-user"
$env:GRADLE_USER_HOME  = Join-Path $Tools "gradle-home"     # keeps caches off C:
# Network re-signs TLS with a CA that is only in the Windows store; also needed by the wrapper JVM.
$env:GRADLE_OPTS       = "-Djavax.net.ssl.trustStoreType=Windows-ROOT"
$env:Path = "$env:JAVA_HOME\bin;$env:Path"

# Gradle dist from the local zip (download is blocked here); no-op once seeded.
$propsFile = Join-Path $Twa "gradle\wrapper\gradle-wrapper.properties"
$distLine = (Get-Content $propsFile | Where-Object { $_ -like "distributionUrl=*" })
$distUrl = ($distLine -replace '^distributionUrl=', '') -replace '\\:', ':'
python -I (Join-Path $Tools "seed_gradle_dist.py") $env:GRADLE_USER_HOME (Join-Path $Tools "downloads\gradle-8.7-bin.zip") $distUrl
if ($LASTEXITCODE -ne 0) { throw "could not seed Gradle distribution" }

$gradleArgs = @("assembleRelease", "--console=plain", "--no-daemon")
if ($Standalone) { $gradleArgs += "-PtwaWebView=true" } elseif ($StandaloneChrome) { $gradleArgs += "-PtwaStandalone=true" } else { $gradleArgs += "-PtwaUrl=$Url" }
if ($Package) { $gradleArgs += "-PtwaPackage=$Package" }
# Standalone builds get an auto versionCode (minutes since 2026-01-01, always rising) so each build installs over the last.
if (-not $VersionCode -and $Bundled) { $VersionCode = [int](((Get-Date) - (Get-Date -Year 2026 -Month 1 -Day 1 -Hour 0 -Minute 0 -Second 0)).TotalMinutes) }
if ($VersionCode) { $gradleArgs += "-PtwaVersionCode=$VersionCode" }
if ($VersionName) { $gradleArgs += "-PtwaVersionName=$VersionName" }
if ($okLocal) { $gradleArgs += "-PtwaAllowLocal=true" }
# remove the previous output so a failed build can never be reported as OK with a stale APK
$apkOut = Join-Path $Twa "app\build\outputs\apk\release\app-release.apk"
if (Test-Path $apkOut) { Remove-Item $apkOut -Force }

$what = if ($Standalone) { "WebView (game bundled, light mode)" } elseif ($StandaloneChrome) { "standalone + Chrome (game bundled)" } else { $Url }
Write-Host "Building APK for $what (log: $Log)"
if ($VersionCode) { Write-Host "versionCode $VersionCode" }
$t0 = Get-Date
# cmd's `start /BELOWNORMAL` sets the priority (this host runs PowerShell in constrained mode, no .NET calls)
$cmdLine = 'cd /d "' + $Twa + '" && start "" /B /WAIT /BELOWNORMAL gradlew.bat ' + ($gradleArgs -join ' ') + ' > "' + $Log + '" 2>&1'
cmd.exe /c $cmdLine
$code = $LASTEXITCODE

if ($code -eq 0 -and -not (Select-String -Path $Log -Pattern "BUILD SUCCESSFUL" -Quiet)) { $code = 1 }  # `start /WAIT` can hide Gradle's exit code
if ($code -ne 0) {
    Write-Host "BUILD FAILED (exit $code). Last lines of the log:"
    Get-Content $Log -Tail 25
    exit $code
}

$apk = Join-Path $Twa "app\build\outputs\apk\release\app-release.apk"
if (-not (Test-Path $apk)) { throw "APK not found at $apk" }
Copy-Item $apk $Out -Force
$kb = [int]((Get-Item $Out).Length / 1KB)
$secs = [int]((Get-Date) - $t0).TotalSeconds
Write-Host "OK: $Out ($kb KB) in $secs s"
