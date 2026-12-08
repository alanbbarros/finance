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
