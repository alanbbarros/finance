# syntax=docker/dockerfile:1
# Imagem única do Finance: o Spring Boot serve a API (/api) e o build do
# Angular (/) no mesmo processo (ADR 0017). É a mesma imagem no sandbox, no
# smoke test do CI e em produção; só as variáveis de ambiente mudam (ADR 0019).

# --- 1. Frontend: build de produção do Angular -----------------------------
FROM node:24-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# --- 2. Backend: jar com o Angular dentro de static/ -----------------------
FROM maven:3.10.2-eclipse-temurin-27 AS api
WORKDIR /workspace
COPY backend/pom.xml ./
COPY backend/src ./src
COPY --from=web /web/dist/finance-web/browser ./src/main/resources/static
# Testes e formatação rodam no CI, não no build da imagem.
RUN --mount=type=cache,target=/root/.m2 mvn -q -B -DskipTests package
# Jar "explodido" (app + lib/): sobe mais rápido e permite o cache CDS abaixo.
RUN java -Djarmode=tools -jar target/finance-api.jar extract --destination /extracted

# --- 3. Runtime ------------------------------------------------------------
FROM eclipse-temurin:21-jre-alpine
# apk upgrade: a imagem base é republicada de tempos em tempos, mas os pacotes
# do Alpine (openssl, busybox...) recebem correção antes disso. Cada release
# sai com as correções do dia, e o Trivy da imagem (deploy.yml) confere.
RUN apk upgrade --no-cache \
    && apk add --no-cache tzdata \
    && addgroup -S app && adduser -S -G app app
WORKDIR /app
COPY --from=api --chown=app:app /extracted/ ./

# Ajustes para o Render Free: 512 MB e 0,1 CPU (ADR 0017). Medidos com
# `docker run --cpus=0.1 --memory=512m` (docs/learning-log.md, Fase 2).
#   SerialGC ............ um coletor sem threads extras; sobra CPU para o app
#   MaxRAMPercentage=60 . heap pelo limite do container (~300 MB), o resto
#                         fica para metaspace, threads e código compilado
#   Xss512k ............. pilha menor por thread (o padrão é 1 MB)
#   TieredStopAtLevel=1 . só o compilador C1: sobe bem mais rápido com pouca
#                         CPU; o pico de desempenho do C2 não faz falta aqui
#   SharedArchiveFile ... cache CDS das classes, gerado abaixo
ENV JAVA_FLAGS="-XX:+UseSerialGC -XX:MaxRAMPercentage=60 -Xss512k -XX:TieredStopAtLevel=1 -Duser.timezone=America/Sao_Paulo"

# Treino do CDS: sobe o contexto do Spring sem banco e sai logo depois do
# refresh, gravando as classes carregadas em app.jsa. Na subida real, a JVM
# lê esse arquivo em vez de carregar e verificar cada classe de novo.
RUN java $JAVA_FLAGS -XX:ArchiveClassesAtExit=app.jsa \
        -Dspring.context.exit=onRefresh \
        -Dspring.flyway.enabled=false \
        -Dspring.jpa.hibernate.ddl-auto=none \
        -Dspring.jpa.database-platform=org.hibernate.dialect.PostgreSQLDialect \
        -Dspring.jpa.properties.hibernate.boot.allow_jdbc_metadata_access=false \
        -jar finance-api.jar \
    && chown app:app app.jsa
USER app

# Fuso do container e da JVM (ADR 0009). O "hoje" do app já vem do Clock em
# America/Sao_Paulo; isto acerta horários de log e datas de auditoria.
ENV TZ=America/Sao_Paulo \
    SERVER_PORT=8080

# Versão da release em /api/actuator/info ({"app":{"version":"X.Y.Z"}}): o
# workflow de deploy espera ela aparecer para saber que a versão nova entrou
# no ar (a anterior também responde ao liveness). INFO_APP_VERSION vira a
# propriedade info.app.version; o contribuidor "env" do info vem desligado no
# Spring Boot. No fim do arquivo para não invalidar o cache das camadas acima.
ARG APP_VERSION=dev
ENV INFO_APP_VERSION=$APP_VERSION \
    MANAGEMENT_INFO_ENV_ENABLED=true
EXPOSE 8080
# sh -c para expandir $JAVA_FLAGS; exec para o java ser o PID 1 e receber o
# SIGTERM do Render (desligamento gracioso).
ENTRYPOINT ["sh", "-c", "exec java $JAVA_FLAGS -XX:SharedArchiveFile=app.jsa -jar finance-api.jar"]
