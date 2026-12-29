import { describe, expect, it } from 'vitest';
import { CreditCard, Transaction } from './finance.data';
import { projectedInvoiceTransactions } from './projections';

function card(over: Partial<CreditCard> = {}): CreditCard {
  return {
    id: 'c1',
    name: 'Nubank',
    color: '#820ad1',
    last4: '1234',
    invoiceDue: 16,
    closeDay: 8,
    bill: 0,
    paid: false,
    nextBill: 0,
    installments: [],
    ...over,
  };
}

describe('projectedInvoiceTransactions', () => {
  it('projeta fatura fechada nao paga e fatura em acumulacao, cada uma no vencimento', () => {
    const cards = [card({ bill: 400, nextBill: 250 })];

    // 12/06, fechamento dia 8: fatura fechou 08/06 (vence 16/06), proxima fecha 08/07.
    const out = projectedInvoiceTransactions(cards, '2026-06-12');

    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      date: '2026-06-16',
      amount: -400,
      category: 'cartao',
      status: 'scheduled',
      virtual: true,
    });
    expect(out[1]).toMatchObject({ date: '2026-07-16', amount: -250 });
  });

  it('fatura paga sai da projecao; a proxima continua', () => {
    const out = projectedInvoiceTransactions([card({ bill: 400, paid: true, nextBill: 250 })], '2026-06-12');
    expect(out).toHaveLength(1);
    expect(out[0].amount).toBe(-250);
  });

  it('valores zerados nao geram projecao', () => {
    expect(projectedInvoiceTransactions([card()], '2026-06-12')).toHaveLength(0);
  });

  it('antes do fechamento, a fatura "fechada" e a do mes anterior', () => {
    // 05/06, fechamento dia 8: ultima fatura fechada foi 08/05, vence 16/05 (ja vencida).
    const out = projectedInvoiceTransactions([card({ bill: 400 })], '2026-06-05');
    expect(out[0].date).toBe('2026-05-16');
  });

  it('vencimento antes ou igual ao fechamento cai no mes seguinte', () => {
    // Fecha dia 20, vence dia 5: fatura de 20/06 vence 05/07.
    const out = projectedInvoiceTransactions([card({ closeDay: 20, invoiceDue: 5, bill: 400 })], '2026-06-25');
    expect(out[0].date).toBe('2026-07-05');
  });

  it('dia de fechamento maior que o mes e ajustado para o ultimo dia', () => {
    // Fechamento dia 31 visto em 15/03: ciclo fechou em 28/02 (fevereiro clampado).
    const out = projectedInvoiceTransactions([card({ closeDay: 31, invoiceDue: 10, bill: 400 })], '2026-03-15');
    expect(out[0].date).toBe('2026-03-10');
  });

  it('compra parcelada pesa em todas as faturas ate a ultima parcela, nao so na aberta', () => {
    // 4x de 200 a partir da fatura de 08/12; fevereiro ja foi pago adiantado.
    const out = projectedInvoiceTransactions(
      [
        card({
          openInvoice: { closeDate: '2026-12-08', dueDate: '2026-12-16', total: 200 },
          paidCloseDates: ['2027-02-08'],
          installments: [
            { label: 'Notebook', remaining: 4, monthly: 200, firstCloseDate: '2026-12-08', installmentCount: 4 },
            { label: 'Sem agenda', remaining: 2, monthly: 999 },
          ],
        }),
      ],
      '2026-12-01',
      [
        {
          id: 'jan',
          date: '2026-12-20',
          day: 20,
          amount: -50,
          label: 'Mercado',
          category: '',
          status: 'done',
          cardId: 'c1',
        },
      ],
    );

    expect(out.map((o) => [o.date, o.amount])).toEqual([
      ['2026-12-16', -200],
      ['2027-01-16', -250],
      ['2027-03-16', -200],
    ]);
  });

  it('projeta as faturas seguintes a aberta somando os lancamentos de cada ciclo', () => {
    const tx = (id: string, date: string, amount: number, cardId = 'c1'): Transaction => ({
      id,
      date,
      day: Number(date.slice(8)),
      amount,
      label: id,
      category: '',
      status: 'projected',
      cardId,
    });
    const open = { closeDate: '2026-12-08', dueDate: '2026-12-16', total: 600 };
    const out = projectedInvoiceTransactions(
      [card({ openInvoice: open, paidCloseDates: ['2027-03-08'] })],
      '2026-12-01',
      [
        tx('aberta', '2026-12-05', -600), // ja coberta pela fatura aberta
        tx('jan-a', '2027-01-08', -100), // fecha 08/01 (dia do fechamento incluso)
        tx('jan-b', '2026-12-20', -50.25), // depois do fechamento de 08/12 -> ciclo de 08/01
        tx('fev', '2027-02-03', -80),
        tx('estorno', '2027-02-04', 30), // credito nao vira pagamento
        tx('mar-paga', '2027-03-01', -70), // ciclo ja pago
        tx('outro', '2027-01-02', -999, 'c2'), // outro cartao
      ],
    );

    expect(out.map((o) => [o.date, o.amount])).toEqual([
      ['2026-12-16', -600],
      ['2027-01-16', -150.25],
      ['2027-02-16', -80],
    ]);
  });
});
