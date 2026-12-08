$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Parando servicos Docker do projeto..." -ForegroundColor Cyan
docker compose --project-directory $projectRoot down

Write-Host "Docker parado." -ForegroundColor Green
Write-Host "Se as janelas do backend ou Angular ainda estiverem abertas, feche-as com Ctrl+C."
