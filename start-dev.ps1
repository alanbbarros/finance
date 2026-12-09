$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendPath = Join-Path $projectRoot "backend"
$frontendPath = Join-Path $projectRoot "frontend"

function Assert-Command {
    param(
        [Parameter(Mandatory = $true)]
        [string] $Name
    )

    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "Comando '$Name' nao encontrado no PATH."
    }
}

Write-Host "Verificando ferramentas..." -ForegroundColor Cyan
Assert-Command "docker"
Assert-Command "mvn"
Assert-Command "npm"

Write-Host "Subindo Postgres no Docker..." -ForegroundColor Cyan
docker compose --project-directory $projectRoot up -d postgres

# Login Google (ADR 0008): o Spring lê o client de dev e a conta do dono das
# variáveis de ambiente. Copia só essas três do .env (as de banco do .env
# apontam para o host "postgres" do compose e quebrariam o mvn local).
$envFile = Join-Path $projectRoot ".env"
if (Test-Path $envFile) {
    foreach ($line in Get-Content $envFile) {
        if ($line -match '^\s*(GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET|APP_OWNER_EMAIL)\s*=\s*(.*)$') {
            # Tira aspas em volta, como o docker compose faz com o .env.
            Set-Item -Path "Env:$($Matches[1])" -Value $Matches[2].Trim().Trim('"', "'")
        }
    }
} else {
    Write-Host "Sem .env: o login com Google nao vai funcionar (copie o .env.example)." -ForegroundColor Yellow
}

Write-Host "Abrindo backend Spring Boot..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    "Set-Location '$backendPath'; mvn spring-boot:run"
)

Write-Host "Abrindo frontend Angular..." -ForegroundColor Cyan
$frontendCommand = "Set-Location '$frontendPath'; if (-not (Test-Path node_modules)) { npm install }; npm start"
Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    $frontendCommand
)

Write-Host "Ambiente iniciado." -ForegroundColor Green
Write-Host "Frontend: http://localhost:4200"
Write-Host "API:      http://localhost:8080/api"

Start-Sleep -Seconds 3
Start-Process "http://localhost:4200"
