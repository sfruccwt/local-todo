param([switch]$InputTrial)

$ErrorActionPreference = 'Stop'
$workspace = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$phone = Join-Path $workspace 'android-link/run/phone.ps1'
$endpoint = if ($InputTrial) { 'input-trial' } else { 'tasks' }
$rows = & $phone shell "content query --uri content://local.personaltodo.read/$endpoint --projection json"
if ($LASTEXITCODE -ne 0) { throw '读取手机待办失败' }
$row = $rows | Where-Object { $_ -match '^Row: 0 json=' } | Select-Object -First 1
if ($null -eq $row) { throw '手机未返回待办 JSON' }
$json = $row.Substring('Row: 0 json='.Length)
$null = ConvertFrom-Json -InputObject $json -ErrorAction Stop
Write-Output $json
