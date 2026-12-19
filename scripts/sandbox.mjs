#!/usr/bin/env node
/**
 * Ambiente local descartável com dados FICTÍCIOS, em um comando.
 *
 *   npm run sandbox          sobe (build), espera a API e roda o seed
 *   npm run sandbox:down     derruba e APAGA o banco do sandbox
 *
 * Com SANDBOX_IMAGE=<imagem no Docker local>, sobe essa imagem pronta, sem
 * build, com 0,1 CPU e 512 MB como no Render (docker-compose.smoke.yml). É o
 * smoke E2E da imagem de release no CI (.github/actions/e2e-smoke).
 *
 * Isolamento: projeto Docker próprio ("finance-sandbox"), volume próprio,
 * portas próprias e variáveis do .env.example (nunca do seu .env). O seu
 * ambiente de dev (projeto "finance", banco com dados reais) não é tocado.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'finance-sandbox';
const PORTS = { POSTGRES_PORT: '55432', APP_PORT: '14200', OIDC_PORT: '14300' };
// Um processo só serve o Angular (/) e a API (/api).
const WEB = `http://localhost:${PORTS.APP_PORT}`;
const API = `${WEB}/api`;

// Variáveis exportadas no seu shell venceriam o --env-file na interpolação do
// compose; removê-las garante que o sandbox use só os valores do .env.example
// (inclusive BIND_ADDRESS: o sandbox fica sempre no loopback, ADR 0027).
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(POSTGRES_(DB|USER|PASSWORD|PORT)|SPRING_DATASOURCE_\w+|APP_PORT|OIDC_PORT|BIND_ADDRESS|CONTAINER_PREFIX|GOOGLE_CLIENT_\w+|APP_OWNER_EMAIL)$/.test(key)) delete env[key];
}
Object.assign(env, PORTS, { CONTAINER_PREFIX: PROJECT });
const IMAGE = process.env.SANDBOX_IMAGE;
const compose = (...args) => {
  const result = spawnSync(
    'docker',
    [
      'compose', '-p', PROJECT, '--env-file', join(root, '.env.example'),
      // Por cima do compose normal: o login vai para o OIDC de mentira.
      '-f', join(root, 'docker-compose.yml'), '-f', join(root, 'docker-compose.sandbox.yml'),
      ...(IMAGE ? ['-f', join(root, 'docker-compose.smoke.yml')] : []),
      ...args,
    ],
    { stdio: 'inherit', env, cwd: root },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
};

async function waitForApi(timeoutMs = 300_000) {
  const deadline = Date.now() + timeoutMs;
  // Readiness: só fica UP quando o app consegue falar com o banco.
  process.stdout.write(`Esperando a API em ${API}/actuator/health/readiness `);
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${API}/actuator/health/readiness`);
      if (res.ok) {
        console.log(' ok');
        return;
      }
    } catch {
      // ainda subindo
    }
    process.stdout.write('.');
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('A API não respondeu a tempo. Veja: docker compose -p finance-sandbox logs app');
}

const command = process.argv[2] ?? 'up';
if (command === 'down') {
  compose('down', '--volumes', '--remove-orphans');
} else if (command === 'up') {
  if (IMAGE) console.log(`Imagem: ${IMAGE} (sem build; 0,1 CPU e 512 MB, como no Render)`);
  compose('up', IMAGE ? '--no-build' : '--build', '--detach', '--wait', 'postgres', 'oidc', 'app');
  await waitForApi();
  const seed = spawnSync(process.execPath, [join(root, 'scripts', 'seed-dev.mjs')], {
    stdio: 'inherit',
    env: { ...process.env, API_BASE: API },
  });
  if (seed.status !== 0) process.exit(seed.status ?? 1);
  console.log(`\nSandbox no ar: ${WEB}  (API: ${API})`);
  console.log('Para derrubar e apagar os dados fictícios: npm run sandbox:down');
} else {
  console.error(`Comando desconhecido: ${command}. Use "up" ou "down".`);
  process.exit(2);
}
