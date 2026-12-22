# Play the game on an Android phone over USB: starts the local server, maps phone localhost:8000 -> PC, installs the test APK.
# Usage: powershell -ExecutionPolicy Bypass -File tools\run_on_phone.ps1 [-Apk dist\san-ma-local.apk] [-NoInstall]
param(
    [string]$Apk,
    [switch]$NoInstall
)
$ErrorActionPreference = "Stop"
$Repo = Split-Path -Parent $PSScriptRoot
if (-not $Apk) { $Apk = Join-Path $Repo "dist\san-ma-local.apk" }
$Adb = "D:\Users\thaidv\tools\android\sdk\platform-tools\adb.exe"
if (-not (Test-Path $Adb)) { throw "adb not found: $Adb" }

$devs = & $Adb devices | Select-String "`tdevice$"
if (-not $devs) { throw "No phone found. Enable USB debugging, plug the cable in, accept the prompt on the phone, then run again." }

# Server binds 127.0.0.1:8000; adb reverse makes the phone's localhost:8000 reach it (localhost counts as a secure context for WebXR).
$running = Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.CommandLine -like '*serve.py*' }
if (-not $running) {
    cmd /c start "san-ma server" /BELOWNORMAL /MIN python (Join-Path $Repo "tools\serve.py")
    Start-Sleep -Seconds 2
}
& $Adb reverse tcp:8000 tcp:8000 | Out-Null
"Port 8000 mapped to the phone."

if (-not $NoInstall) {
    if (-not (Test-Path $Apk)) { throw "APK not found: $Apk (build: tools\build_apk.ps1 -Url http://localhost:8000/game/ -AllowLocal -Out dist\san-ma-local.apk)" }
    & $Adb install -r $Apk
}
"Ready. Open the 'Săn Ma' app on the phone (or Chrome: http://localhost:8000/game/). Keep this PC on and the cable plugged in while playing."
