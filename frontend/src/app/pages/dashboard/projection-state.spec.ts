import { describe, expect, it } from 'vitest';
import { Observable, Subject, of, throwError } from 'rxjs';
import type { Projection } from '../../services/api/projection-api.service';
import { INITIAL_PROJECTION_STATE, ProjectionState, horizonFor, trackProjection } from './projection-state';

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
      overdueIncomes: 0,
      overdueIncomeCount: 0,
      payments: 900,
      paymentCount: 3,
      spending: null,
      spendingMonths: [],
      leftover: null,
      leftoverWithoutSpending: leftover,
    },
    pendingConfirmations: [],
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

    expect(last()).toEqual({ data: ok, days: 30, loading: false, failed: false });
  });

  it('mantém a última resposta boa e marca a falha quando um pedido dá erro', () => {
    const ok = projection(3600);
    const { days$, last } = run((days) => (days === 30 ? of(ok) : throwError(() => new Error('503'))));

    days$.next(30);
    days$.next(60);

    expect(last()).toEqual({ data: ok, days: 30, loading: false, failed: true });
  });

  it('tentar de novo limpa o aviso e, se der certo, traz a resposta nova', () => {
    let fail = true;
    const ok = projection(3600);
    const { days$, states, last } = run(() => (fail ? throwError(() => new Error('503')) : of(ok)));

    days$.next(30);
    expect(last()).toEqual({ data: null, days: null, loading: false, failed: true });

    fail = false;
    const before = states.length;
    days$.next(30);

    expect(states[before]).toEqual({ data: null, days: null, loading: true, failed: false });
    expect(last()).toEqual({ data: ok, days: 30, loading: false, failed: false });
  });

  it('ao trocar a janela, não mostra os números da anterior enquanto a nova carrega', () => {
    const responses = new Map<number, Subject<Projection>>();
    const { days$, last } = run((days) => {
      const response = new Subject<Projection>();
      responses.set(days, response);
      return response;
    });
    const p30 = projection(3600);
    const p60 = projection(5200);

    days$.next(30);
    responses.get(30)?.next(p30);
    expect(horizonFor(last(), 30)).toBe(p30.horizon);

    days$.next(60);
    expect(last()).toMatchObject({ data: p30, days: 30, loading: true });
    expect(horizonFor(last(), 60)).toBeNull();

    responses.get(60)?.next(p60);
    expect(horizonFor(last(), 60)).toBe(p60.horizon);
  });

  it('começa carregando, sem resposta', () => {
    expect(INITIAL_PROJECTION_STATE).toEqual({ data: null, days: null, loading: true, failed: false });
    expect(horizonFor(INITIAL_PROJECTION_STATE, 30)).toBeNull();
  });
});
