$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $repoRoot ".env.qa"

if (Test-Path $envPath) {
  throw ".env.qa already exists. It was not overwritten."
}

& git -C $repoRoot check-ignore --quiet ".env.qa"
if ($LASTEXITCODE -ne 0) {
  throw ".env.qa is not ignored by Git; refusing to write local secrets."
}

$secretBytes = New-Object byte[] 32
$random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try {
  $random.GetBytes($secretBytes)
  $jwtSecret = [BitConverter]::ToString($secretBytes).Replace("-", "").ToLowerInvariant()
} finally {
  [Array]::Clear($secretBytes, 0, $secretBytes.Length)
  $random.Dispose()
}

$content = @(
  "NODE_ENV=development"
  "DATABASE_ENV=qa"
  "MONGODB_URI=mongodb://127.0.0.1:27017/havestra_qa"
  "JWT_SECRET=$jwtSecret"
  "PORT=5000"
  "HOST=127.0.0.1"
  "DEV_HOST=127.0.0.1"
  "SEED_DATA=false"
  "LOCAL_QA_TEST_OTP_ENABLED=true"
  "UNISMS_API_KEY="
  "UNISMS_SENDER_ID="
  "SUPABASE_URL="
  "SUPABASE_SERVICE_ROLE_KEY="
  "SUMSUB_APP_TOKEN="
  "SUMSUB_SECRET_KEY="
  "SUMSUB_LEVEL_NAME="
  "SUMSUB_WEBHOOK_SECRET="
  "EMAIL_HOST="
  "EMAIL_PORT="
  "EMAIL_USER="
  "EMAIL_PASS="
  "PAYMENT_GATEWAY_API_KEY="
  "PAYMENT_GATEWAY_SECRET="
  "CORS_ORIGINS="
) -join "`n"

Set-Content -LiteralPath $envPath -Value $content -Encoding ASCII
Write-Output "Created ignored local QA config with a new random JWT secret."
Write-Output "Target: loopback MongoDB, havestra_qa; OTP mock enabled; UniSMS disabled."
