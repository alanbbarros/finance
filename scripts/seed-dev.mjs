#!/usr/bin/env node
/**
 * Seed de desenvolvimento — popula a base com dados realistas para visualizar as
 * telas cheias (dívidas, lançamentos, recorrências). Semeia VIA REST, então o
 * backend gera parcelas e agregados corretamente.
 *
 * É aditivo e idempotente: mantém os cartões existentes e só semeia um tipo se a
 * tabela correspondente estiver vazia (roda de novo sem duplicar).
 *
 *   node scripts/seed-dev.mjs
 *   API_BASE=http://localhost:8080/api API_SESSION=<cookie SESSION> node scripts/seed-dev.mjs
 *
 * A API exige login: veja scripts/api-session.mjs (no sandbox o login é
 * automático; no dev com o Google real, passe o cookie em API_SESSION).
 */
import { openSession } from './api-session.mjs';

const API = process.env.API_BASE || 'http://localhost:8080/api';
let request;

// ─── Helpers HTTP ────────────────────────────────────────────────────────────
async function api(method, path, body) {
  request ??= await openSession(API);
  const res = await request(method, path, body);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${method} ${path} → ${res.status} ${res.statusText}\n${text}`);
  }
  return res.status === 204 ? null : res.json();
}
const get = (p) => api('GET', p);
const post = (p, b) => api('POST', p, b);

// ─── Datas relativas ao mês corrente ─────────────────────────────────────────
const now = new Date();
const Y = now.getFullYear();
const M = now.getMonth(); // 0-based
const iso = (year, month0, day) =>
  `${year}-${String(month0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const thisMonth = (day) => iso(Y, M, day);
const nextMonth = (day) => iso(M === 11 ? Y + 1 : Y, (M + 1) % 12, day);

// ─── Payloads ────────────────────────────────────────────────────────────────
function buildDebts(cardId) {
  return [
    {
      label: 'Empréstimo para quitar cartões', creditor: 'Nubank',
      originalAmount: 8000, monthlyAmount: 780, totalInstallments: 12, paidInstallments: 3,
      nextDueDate: nextMonth(10), category: 'emprestimo', cardId,
      priority: true, payrollDeducted: false, settlement: false,
    },
    {
      label: 'Consignado INSS', creditor: 'Banco BMG',
      originalAmount: 15000, monthlyAmount: 520, totalInstallments: 36, paidInstallments: 8,
      nextDueDate: nextMonth(5), category: 'emprestimo', cardId: null,
      priority: false, payrollDeducted: true, settlement: false,
    },
    {
      label: 'Financiamento do carro (pai)', creditor: 'Banco Itaú',
      originalAmount: 42000, monthlyAmount: 1150, totalInstallments: 48, paidInstallments: 20,
      nextDueDate: thisMonth(15), category: 'familia', cardId: null,
      priority: false, payrollDeducted: false, settlement: true,
    },
  ].map((d) => ({ ...d, totalAmount: Math.round(d.monthlyAmount * d.totalInstallments * 100) / 100 }));
}

function buildTransactions(cardId) {
  return [
    { date: thisMonth(5),  amount:  6500, category: 'salary',      label: 'Salário',              status: 'done' },
    { date: thisMonth(8),  amount:  -420, category: 'mercado',     label: 'Mercado da semana',    status: 'done' },
    { date: thisMonth(9),  amount:  -450, category: 'lazer',       label: 'Tênis de corrida',     status: 'done', cardId },
    { date: thisMonth(10), amount: -1800, category: 'moradia',     label: 'Aluguel',              status: 'done' },
    { date: thisMonth(11), amount:  -300, category: 'familia',     label: 'Farmácia (compra do pai)', status: 'done', cardId, thirdParty: true },
    { date: thisMonth(12), amount:   -60, category: 'transporte',  label: 'Corridas de app',      status: 'done' },
    { date: thisMonth(14), amount:   -95, category: 'saude',       label: 'Consulta + remédios',  status: 'done' },
    { date: thisMonth(15), amount:  -380, category: 'mercado',     label: 'Mercado da semana',    status: 'done' },
    { date: thisMonth(16), amount:  -140, category: 'alimentacao', label: 'Almoço fora',          status: 'done' },
    { date: thisMonth(20), amount:  -230, category: 'contas',      label: 'Conta de luz',         status: 'scheduled' },
    { date: thisMonth(22), amount:   -70, category: 'lazer',       label: 'Cinema',               status: 'scheduled' },
    { date: thisMonth(26), amount:  -260, category: 'mercado',     label: 'Feira do mês',         status: 'projected' },
  ].map((t) => ({ cardId: null, thirdParty: false, ...t }));
}

function buildRecurring() {
  const start = nextMonth(1);
  return [
    { label: 'Salário mensal', amount: 6500, category: 'salary',  dayOfMonth: 5,  startDate: start },
    { label: 'Aluguel',        amount: -1800, category: 'moradia', dayOfMonth: 10, startDate: start },
    { label: 'Assinatura streaming', amount: -55, category: 'lazer', dayOfMonth: 18, startDate: start },
  ].map((r) => ({
    cardId: null, endDate: null, currentInstallment: null, totalInstallments: null, active: true, ...r,
  }));
}

// ─── Execução ────────────────────────────────────────────────────────────────
async function seedType(name, existing, items, path) {
  if (existing.length > 0) {
    console.log(`• ${name}: já existem ${existing.length} registro(s) — pulando.`);
    return 0;
  }
  let created = 0;
  for (const item of items) {
    await post(path, item);
    created++;
  }
  console.log(`✓ ${name}: ${created} criado(s).`);
  return created;
}

async function main() {
  console.log(`Seed de desenvolvimento → ${API}`);

  let cards = await get('/cards');
  if (cards.length === 0) {
    await post('/cards', {
      name: 'Cartão Exemplo', color: '#8a05be', last4: '0000', brand: 'MASTER',
      creditLimit: 5000, closeDay: 3, invoiceDue: 10,
    });
    cards = await get('/cards');
    console.log('✓ Cartões: 1 criado (Cartão Exemplo).');
  }
  const cardId = cards[0].id;
  console.log(`• Vinculando dívidas e lançamentos a "${cards[0].name}".`);

  const [debts, transactions, recurring] = await Promise.all([
    get('/debts'), get('/transactions'), get('/recurring-transactions'),
  ]);

  await seedType('Dívidas', debts, buildDebts(cardId), '/debts');
  await seedType('Lançamentos', transactions, buildTransactions(cardId), '/transactions');
  await seedType('Recorrências', recurring, buildRecurring(), '/recurring-transactions');

  console.log('\nPronto. Recarregue a aplicação para ver as telas populadas.');
}

main().catch((err) => {
  console.error('\n✗ Falha no seed:');
  console.error(err.message || err);
  console.error('\nO backend está no ar? Confira API_BASE (padrão http://localhost:8080/api).');
  process.exit(1);
});
