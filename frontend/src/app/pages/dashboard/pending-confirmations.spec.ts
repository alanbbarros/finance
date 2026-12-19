import { describe, expect, it, vi } from 'vitest';
import { computed, signal } from '@angular/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import type { PendingConfirmation } from '../../services/api/projection-api.service';
import { confirmPending, confirmationNotices, incomeTipFor } from './pending-confirmations';

// Valores e nomes inventados.
const salary: PendingConfirmation = {
  id: 'tx-salario',
  kind: 'income',
  date: '2026-12-15',
  label: 'Salário',
  amount: 3000,
};
const internet: PendingConfirmation = {
  id: 'tx-internet',
  kind: 'payment',
  date: '2026-12-08',
  label: 'Internet',
  amount: -99.9,
};

describe('confirmationNotices', () => {
  it('pergunta "Recebeu?" para entrada e "Pagou?" para conta, um aviso por item', () => {
    expect(confirmationNotices([internet, salary])).toEqual([
      { id: 'tx-internet', text: 'Internet de 08/12 (R$ 99,90) ainda não marcado. Pagou?', action: 'Paguei' },
      { id: 'tx-salario', text: 'Salário de 15/12 (R$ 3.000,00) ainda não marcado. Recebeu?', action: 'Recebi' },
    ]);
  });

  it('não mostra nada quando não há pendências (ou ainda não há resposta)', () => {
    expect(confirmationNotices([])).toEqual([]);
    expect(confirmationNotices(undefined)).toEqual([]);
    expect(confirmationNotices(null)).toEqual([]);
  });

  it('esconde o que o store já tem como feito, sem esperar a projeção nova', () => {
    expect(confirmationNotices([internet, salary], new Set(['tx-salario'])).map((n) => n.id)).toEqual(['tx-internet']);
  });
});

describe('confirmPending', () => {
  it('marca o lançamento e, com o sim do servidor, recarrega a projeção', () => {
    const answer = new Subject<void>();
    const markDone = vi.fn((): Observable<void> => answer);
    const reload = vi.fn();

    confirmPending('tx-salario', { markDone, reload });

    expect(markDone).toHaveBeenCalledWith('tx-salario');
    expect(reload).not.toHaveBeenCalled();
    answer.next();
    answer.complete();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('não recarrega quando a marcação falha (o aviso continua)', () => {
    const reload = vi.fn();

    confirmPending('tx-salario', { markDone: () => throwError(() => new Error('500')), reload });

    expect(reload).not.toHaveBeenCalled();
  });

  it('o aviso some depois de marcar e recarregar, quando não sobra pendência', () => {
    // Store e projeção de mentira: marcar tira o item da próxima resposta.
    const pending = signal<PendingConfirmation[]>([salary]);
    const done = signal<ReadonlySet<string>>(new Set());
    const notices = computed(() => confirmationNotices(pending(), done()));
    expect(notices().map((n) => n.action)).toEqual(['Recebi']);

    confirmPending('tx-salario', {
      markDone: (id) => {
        done.set(new Set([id]));
        return of(undefined);
      },
      reload: () => pending.set([]),
    });

    expect(notices()).toEqual([]);
  });
});

describe('incomeTipFor', () => {
  it('explica a parte atrasada das entradas', () => {
    expect(incomeTipFor({ end: '2027-01-15', overdueIncomes: 3000, overdueIncomeCount: 1 })).toBe(
      'Salários e outras entradas agendadas até 15/01, somados ao saldo de hoje. ' +
        'Inclui R$ 3.000,00 de uma entrada atrasada que ainda não foi marcada como recebida',
    );
    expect(incomeTipFor({ end: '2027-01-15', overdueIncomes: 3500, overdueIncomeCount: 2 })).toContain(
      'Inclui R$ 3.500,00 de 2 entradas atrasadas que ainda não foram marcadas como recebidas',
    );
  });

  it('sem atraso, a dica de sempre', () => {
    expect(incomeTipFor({ end: '2027-01-15', overdueIncomes: 0, overdueIncomeCount: 0 })).toBe(
      'Salários e outras entradas agendadas até 15/01, somados ao saldo de hoje',
    );
  });
});
