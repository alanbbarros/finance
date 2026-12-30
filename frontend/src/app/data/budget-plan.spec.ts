import { describe, expect, it } from 'vitest';
import { Debt, DebtInstallment } from './finance.data';
import { pendingCashInstallments } from './budget-cash';
import {
  TxLike,
  budgetCategoryActivity,
  categoryLimitBalance,
  debtTransactionIds,
  deriveMonthBase,
  envelopeActivity,
  envelopeSpentByCategory,
  monthProgress,
} from './budget-plan';

function tx(date: string, amount: number, over: Partial<TxLike> = {}): TxLike {
  return {
    date,
    day: Number(date.slice(8, 10)),
    amount,
    category: 'mercado',
    label: 'lancamento',
    status: 'done',
    ...over,
  };
}

function installment(over: Partial<DebtInstallment> = {}): DebtInstallment {
  return {
    id: 'i1',
    sequenceNo: 1,
    dueDate: '2026-06-20',
    plannedAmount: 700,
    status: 'pending',
    ...over,
  };
}

function debt(over: Partial<Debt> = {}): Debt {
  return {
    id: 'd1',
    label: 'Emprestimo',
    creditor: 'Banco',
    originalAmount: 7200,
    totalAmount: 8400,
    paidAmount: 0,
    remainingAmount: 8400,
    projectedTotalAmount: 8400,
    savedAmount: 0,
    totalInstallments: 12,
    paidInstallments: 0,
    monthlyAmount: 700,
    nextDueDate: '2026-06-20',
    projectedPayoffDate: '2027-05-20',
    category: 'emprestimo',
    priority: false,
    payrollDeducted: false,
    settlement: false,
    installments: [installment()],
    ...over,
  };
}

describe('deriveMonthBase', () => {
  it('renda = entradas regulares do mes (realizadas + agendadas), sem repasses', () => {
    const base = deriveMonthBase(
      [
        tx('2026-06-01', 3000),
        tx('2026-06-15', 2000, { status: 'scheduled' }),
        tx('2026-06-20', 100, { status: 'projected' }), // projecao fora
        tx('2026-06-21', 50, { thirdParty: true }), // dinheiro do pai fora
        tx('2026-06-22', 500, { type: 'settlement' }), // estorno de acerto fora
        tx('2026-05-30', 9999), // outro mes fora
      ],
      [],
      '2026-06',
    );

    expect(base.incomeTotal).toBe(5000);
    expect(base.incomes.map((i) => i.realized)).toEqual([true, false]);
  });

  it('fixos = lancamentos de recorrencia, com a via certa (caixa ou cartao)', () => {
    const base = deriveMonthBase(
      [
        tx('2026-06-05', -200, { recurringId: 'r1' }),
        tx('2026-06-08', -150, { recurringId: 'r2', cardId: 'c1' }),
        tx('2026-06-09', -300), // avulso nao e fixo
      ],
      [],
      '2026-06',
    );

    expect(base.fixosTotal).toBe(350);
    expect(base.fixos.map((f) => f.via)).toEqual(['caixa', 'cartao']);
  });

  it('parcelas do mes viram compromissos com a via da divida; consignado fica separado', () => {
    const debts = [
      debt(), // caixa
      debt({ id: 'd2', label: 'Cartao loja', cardId: 'c1' }), // cartao
      debt({ id: 'd3', label: 'Carro', settlement: true }), // acerto
      debt({
        id: 'd4',
        label: 'Consignado',
        payrollDeducted: true,
        installments: [installment({ plannedAmount: 1000 })],
      }), // folha
      debt({ id: 'd5', installments: [installment({ dueDate: '2026-07-20' })] }), // fora do mes
    ];
    const base = deriveMonthBase([], debts, '2026-06');

    expect(base.dividas.map((d) => d.via)).toEqual(['caixa', 'cartao', 'acerto']);
    expect(base.dividasTotal).toBe(2100);
    // Consignado e informativo: nao entra nos compromissos porque o salario ja chega liquido.
    expect(base.payrollTotal).toBe(1000);
    expect(base.committedTotal).toBe(2100);
  });

  it('verba livre = renda menos compromissos (fixos + dividas, sem consignado)', () => {
    const base = deriveMonthBase(
      [tx('2026-06-01', 5000), tx('2026-06-05', -200, { recurringId: 'r1' })],
      [debt()],
      '2026-06',
    );
    expect(base.committedTotal).toBe(900);
    expect(base.available).toBe(4100);
  });
});

describe('envelopeSpentByCategory', () => {
  it('distingue uma compra prevista do saldo inicial de fatura sem categoria', () => {
    const purchase = tx('2026-06-05', -80, { cardId: 'c1', status: 'projected' });
    const invoiceOpening = tx('2026-06-05', -850, { cardId: 'c1', status: 'projected', category: '' });
    expect(envelopeActivity([purchase, invoiceOpening], [], '2026-06')).toEqual([purchase]);
  });

  it('soma por categoria apenas o gasto livre, em competencia', () => {
    const spent = envelopeSpentByCategory(
      [
        tx('2026-06-05', -100),
        tx('2026-06-06', -50, { status: 'scheduled' }), // agendado tambem consome envelope
        tx('2026-06-07', -80, { category: 'lazer' }),
        tx('2026-06-08', -30, { cardId: 'c1' }), // compra no cartao conta na data da compra
      ],
      [],
      '2026-06',
    );

    expect(spent['mercado']).toBe(180);
    expect(spent['lazer']).toBe(80);
  });

  it('compromissos e repasses nao comem envelope', () => {
    const d = debt();
    d.installments[0].transactionId = 't-debt';
    const spent = envelopeSpentByCategory(
      [
        tx('2026-06-05', -700, { id: 't-debt', category: 'emprestimo' }), // parcela de divida
        tx('2026-06-06', -200, { recurringId: 'r1' }), // fixo recorrente
        tx('2026-06-07', -120, { thirdParty: true }), // compra do pai
        tx('2026-06-08', -900, { type: 'invoice_payment' }), // pagamento de fatura
        tx('2026-06-09', -550, { type: 'settlement' }), // pix do acerto
        tx('2026-06-10', -60, { status: 'projected' }), // projecao
        tx('2026-06-11', 3000), // entrada
      ],
      [d],
      '2026-06',
    );

    expect(spent).toEqual({});
  });

  it('parcela paga de uma divida excluida continua fora do gasto livre', () => {
    const paid = tx('2026-06-05', -700, { id: 't-debt', category: 'emprestimo', debtPayment: true });

    expect(envelopeSpentByCategory([paid], [], '2026-06')).toEqual({});
  });
});

describe('pendingCashInstallments', () => {
  it('projeta apenas parcelas abertas pagas pela conta e sem lançamento vinculado', () => {
    const direct = debt({
      installments: [
        installment(),
        installment({ id: 'i2', status: 'paid' }),
        installment({ id: 'i3', transactionId: 'payment' }),
      ],
    });
    const payment = { ...tx('2026-06-20', -700), id: 'payment', date: '2026-06-20' };
    const installments = pendingCashInstallments(
      [direct, debt({ cardId: 'card' }), debt({ payrollDeducted: true }), debt({ settlement: true })],
      [payment],
    );

    expect(installments).toMatchObject([{ id: 'debt:i1', date: '2026-06-20', amount: -700, status: 'scheduled' }]);
  });
});

describe('budgetCategoryActivity', () => {
  it('separa gastos realizados e previstos, inclusive com pagamento em outro mês', () => {
    const activity = budgetCategoryActivity(
      [
        tx('2026-06-06', -80.46, { cardId: 'card' }),
        tx('2026-06-10', -15.2, { status: 'scheduled' }),
        tx('2026-06-19', -4.34),
        tx('2026-07-10', -80.46, { type: 'invoice_payment' }),
      ],
      [],
      '2026-06',
      '2026-06-10',
    );

    expect(activity.get('mercado')).toEqual({ spent: 80.46, pending: 19.54 });
    expect(categoryLimitBalance(100, 80.46, 19.54)).toBe(0);
    expect(categoryLimitBalance(95.5, 80.46, 19.54)).toBe(-4.5);
  });
});

describe('monthProgress', () => {
  it('mes passado esta 100% decorrido, mes futuro 0%', () => {
    expect(monthProgress('2026-05', '2026-06-12')).toEqual({ elapsed: 31, total: 31, pct: 100 });
    expect(monthProgress('2026-07', '2026-06-12')).toEqual({ elapsed: 0, total: 31, pct: 0 });
  });

  it('mes corrente conta os dias ate hoje', () => {
    expect(monthProgress('2026-06', '2026-06-12')).toEqual({ elapsed: 12, total: 30, pct: 40 });
  });
});

describe('debtTransactionIds', () => {
  it('coleta os ids de transacao vinculados as parcelas', () => {
    const d1 = debt();
    d1.installments[0].transactionId = 't1';
    const d2 = debt({ id: 'd2', installments: [installment(), installment({ id: 'i2', transactionId: 't2' })] });

    expect(debtTransactionIds([d1, d2])).toEqual(new Set(['t1', 't2']));
  });
});
