# Nainstaluje debug APK do připojeného telefonu a odklikne MIUI potvrzení "Instalovat přes USB" (má jen ~10 s).
param([string]$Apk = "$PSScriptRoot\..\Slave.apk")
$Apk = (Resolve-Path $Apk).Path  # Start-Job běží v jiné složce, relativní cesta by se nenašla
$adb = "C:\Android\sdk\platform-tools\adb.exe"
$job = Start-Job { param($adb, $apk) & $adb install -r $apk 2>&1 } -ArgumentList $adb, $Apk
while ($job.State -eq "Running") {
    & $adb shell uiautomator dump /sdcard/bb_ui.xml *> $null
    $xml = (& $adb exec-out cat /sdcard/bb_ui.xml) -join ""
    # potvrzovací tlačítko MIUI (cs/en)
    $m = [regex]::Match($xml, 'text="(Instalovat|Install|Povolit|Allow|Pokračovat v instalaci|Continue installation)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"')
    if ($m.Success) {
        $x = ([int]$m.Groups[2].Value + [int]$m.Groups[4].Value) / 2
        $y = ([int]$m.Groups[3].Value + [int]$m.Groups[5].Value) / 2
        & $adb shell input tap $x $y
        Write-Output "klepnuto na '$($m.Groups[1].Value)' ($x,$y)"
    }
    Start-Sleep -Milliseconds 300
}
Receive-Job $job
