import { describe, expect, it } from 'vitest';
import { Observable, Subject, of, throwError } from 'rxjs';
import type { Projection } from '../../services/api/projection-api.service';
import { ProjectionState, trackProjection } from './projection-state';

// Valores inventados: só o formato importa aqui.
function projection(leftover: number): Projection {
  return {
    today: '2026-03-10',
    balance: 1500,
    freeUntilIncome: {
      incomeDate: '2026-03-20',
      incomeLabel: 'Salário',
      incomeAmount: 3000,
      dueBefore: 400,
      dueCount: 2,
      free: 1100,
    },
    horizon: {
      start: '2026-03-10',
      end: '2026-04-09',
      balance: 1500,
      incomes: 3000,
      incomeCount: 1,
      payments: 900,
      paymentCount: 3,
      spending: null,
      spendingMonths: [],
      leftover: null,
      leftoverWithoutSpending: leftover,
    },
  };
}

function run(fetch: (days: number) => Observable<Projection>) {
  const days$ = new Subject<number>();
  const states: ProjectionState[] = [];
  days$.pipe(trackProjection(fetch)).subscribe((state) => states.push(state));
  return { days$, states, last: () => states[states.length - 1] };
}

describe('trackProjection', () => {
  it('guarda a resposta do backend', () => {
    const ok = projection(3600);
    const { days$, last } = run(() => of(ok));

    days$.next(30);

    expect(last()).toEqual({ data: ok, failed: false });
  });

  it('mantém a última resposta boa e marca a falha quando um pedido dá erro', () => {
    const ok = projection(3600);
    const { days$, last } = run((days) => (days === 30 ? of(ok) : throwError(() => new Error('503'))));

    days$.next(30);
    days$.next(60);

    expect(last()).toEqual({ data: ok, failed: true });
  });

  it('tentar de novo limpa o aviso e, se der certo, traz a resposta nova', () => {
    let fail = true;
    const ok = projection(3600);
    const { days$, states, last } = run(() => (fail ? throwError(() => new Error('503')) : of(ok)));

    days$.next(30);
    expect(last()).toEqual({ data: null, failed: true });

    fail = false;
    const before = states.length;
    days$.next(30);

    expect(states[before]).toEqual({ data: null, failed: false });
    expect(last()).toEqual({ data: ok, failed: false });
  });
});
