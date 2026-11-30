# Løfteloggen, daglig (pipeline/promises/). Registreres som egen planlagt oppgave
# («Bussforsinkelser løftelogg»), uavhengig av nattjobben.
#
#  1. log_promises.mjs: dagens 40 reiser mot preview-siten, lagrer løftene.
#  2. check_promises.py: spiller av alle løfter for dager nattjobben har hentet,
#     og skriver kalibreringsrapporten.
#
# Data: data/promises/ i denne mappa (gitignored). Parquet leses fra hovedmappa,
# der nattjobben skriver.
param([int]$Limit = 0)

$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$out = Join-Path $root "data\promises"
New-Item -ItemType Directory -Force $out | Out-Null
$day = Get-Date -Format "yyyy-MM-dd"
$log = Join-Path $out "run-$day.log"
$env:PROMISES_DIR = $out
$env:PARQUET_DIR = Join-Path (Split-Path -Parent $root) "Bussforsinkelser\data\reise-parquet"
$env:PYTHONIOENCODING = "utf-8"

"=== $(Get-Date -Format s) løftelogg ===" | Out-File -Append -Encoding utf8 $log
$nodeArgs = @("pipeline/promises/log_promises.mjs")
if ($Limit -gt 0) { $nodeArgs += @("--limit", "$Limit") }
& node @nodeArgs *>&1 | Out-File -Append -Encoding utf8 $log
$logExit = $LASTEXITCODE

"=== $(Get-Date -Format s) etterkontroll ===" | Out-File -Append -Encoding utf8 $log
& python pipeline/promises/check_promises.py --json (Join-Path $out "checked.jsonl") *>&1 |
  Tee-Object -FilePath (Join-Path $out "report-$day.txt") | Out-File -Append -Encoding utf8 $log
"=== $(Get-Date -Format s) ferdig (logg: $logExit, kontroll: $LASTEXITCODE) ===" | Out-File -Append -Encoding utf8 $log
exit $logExit
