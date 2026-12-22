param(
  [Parameter(Mandatory = $false)]
  [string]$PrivateKey = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($PrivateKey)) {
  if (-not [string]::IsNullOrWhiteSpace($env:PRIVATE_KEY)) {
    $PrivateKey = $env:PRIVATE_KEY
  } else {
    $dotEnvPath = Join-Path $PSScriptRoot ".env"
    if (Test-Path $dotEnvPath) {
      foreach ($line in Get-Content $dotEnvPath) {
        $trimmed = $line.Trim()
        if ($trimmed -match '^PRIVATE_KEY\s*=\s*(.+)$') {
          $PrivateKey = $Matches[1].Trim().Trim('"').Trim("'")
          break
        }
      }
    }
  }
}

$PrivateKey = $PrivateKey.Trim()
if ([string]::IsNullOrWhiteSpace($PrivateKey)) {
  throw "Missing PRIVATE_KEY. Add PRIVATE_KEY=0x... to contracts/.env or pass -PrivateKey."
}
if ($PrivateKey -match '^[0-9a-fA-F]{64}$') {
  $PrivateKey = "0x$PrivateKey"
}
$env:PRIVATE_KEY = $PrivateKey

Write-Host "Deploying YieldX contracts to Elysium Testnet (99801)..." -ForegroundColor Cyan
Set-Location "$PSScriptRoot"
forge script script/DeployYieldX.s.sol:DeployYieldX --rpc-url elysium_testnet --broadcast --slow
if ($LASTEXITCODE -ne 0) {
  throw "Foundry deployment failed."
}

$broadcastPath = "$PSScriptRoot\broadcast\DeployYieldX.s.sol\99801\run-latest.json"
if (-not (Test-Path $broadcastPath)) {
  throw "Broadcast artifact not found at $broadcastPath"
}

$json = Get-Content $broadcastPath -Raw | ConvertFrom-Json
$vaultAddr = ""
$usdcAddr = ""
$el1Addr = ""
$cwAddr = ""

foreach ($tx in $json.transactions) {
  if ($tx.transactionType -eq "CREATE") {
    if ($tx.contractName -eq "YieldXVault") { $vaultAddr = $tx.contractAddress }
    if ($tx.contractName -eq "MockERC20" -and -not $usdcAddr) { $usdcAddr = $tx.contractAddress }
    if ($tx.contractName -eq "MockEL1Read") { $el1Addr = $tx.contractAddress }
    if ($tx.contractName -eq "MockElysiumCoreWriter") { $cwAddr = $tx.contractAddress }
  }
}

Write-Host "Deployed:" -ForegroundColor Green
Write-Host "  YieldXVault:        $vaultAddr"
Write-Host "  MockERC20 (USDC):      $usdcAddr"
Write-Host "  MockEL1Read:           $el1Addr"
Write-Host "  MockElysiumCoreWriter: $cwAddr"

$envFile = Resolve-Path "$PSScriptRoot\..\web\.env.local"
$existing = Get-Content $envFile -Raw
$cleaned = ($existing -split "`r?`n" | Where-Object { $_ -notmatch '^NEXT_PUBLIC_(VAULT|USDC|EL1READ|COREWRITER)_ADDRESS=' }) -join "`n"
$updated = "$cleaned`nNEXT_PUBLIC_VAULT_ADDRESS=$vaultAddr`nNEXT_PUBLIC_USDC_ADDRESS=$usdcAddr`nNEXT_PUBLIC_EL1READ_ADDRESS=$el1Addr`nNEXT_PUBLIC_COREWRITER_ADDRESS=$cwAddr`n"
Set-Content -Path $envFile -Value $updated -NoNewline

Write-Host "Updated web/.env.local with deployed Elysium Testnet addresses!" -ForegroundColor Green
Write-Host "Restart the web server to activate live on-chain transactions." -ForegroundColor Yellow
