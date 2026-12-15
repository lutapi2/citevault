$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

Write-Host "1. Checking Docker..." -ForegroundColor Cyan
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker is not installed or not in PATH. Run 'wsl --install' and 'winget install -e --id Docker.DockerDesktop' in an Administrator PowerShell, then start Docker Desktop."
}

Write-Host "2. Starting PostgreSQL + pgvector via Docker Compose..." -ForegroundColor Cyan
docker compose up -d --wait
if ($LASTEXITCODE -ne 0) {
    throw "docker compose up failed. Make sure Docker Desktop is running."
}

Write-Host "3. Checking backend/.env..." -ForegroundColor Cyan
$envPath = Join-Path $repoRoot "backend\.env"
if (-not (Test-Path $envPath)) {
    Copy-Item (Join-Path $repoRoot "backend\.env.example") $envPath
    Write-Host "Created backend/.env from .env.example." -ForegroundColor Yellow
}

$envContent = Get-Content $envPath -Raw
if ($envContent -match "(?m)^LLM_API_KEY=\s*$") {
    Write-Warning "LLM_API_KEY is empty in backend/.env. Add your Google AI Studio key before uploading documents."
}

Write-Host "4. Applying Alembic database migrations..." -ForegroundColor Cyan
Push-Location (Join-Path $repoRoot "backend")
try {
    .\.venv\Scripts\python.exe -m alembic upgrade head
    if ($LASTEXITCODE -ne 0) {
        throw "Alembic migration failed."
    }
} finally {
    Pop-Location
}

Write-Host "Bootstrap complete. Start the backend with:" -ForegroundColor Green
Write-Host "  cd backend; .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload"
