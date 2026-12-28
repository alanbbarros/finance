import { Observable, Subscription } from 'rxjs';
import { fmtBRL } from '../../data/finance.data';
import type { HorizonProjection, PendingConfirmation } from '../../services/api/projection-api.service';
import { ddmm } from './timeline/timeline-frame';

/**
 * Aviso "A confirmar" da Visão: um por lançamento atrasado que ainda não foi
 * marcado como feito (a lista vem de GET /projection, a mesma que o bot vai
 * usar para perguntar).
 */
export interface ConfirmationNotice {
  id: string;
  /** "Salário de 15/12 (R$ 3.000,00) ainda não marcado. Recebeu?" */
  text: string;
  /** "Recebi" ou "Paguei". */
  action: string;
  /** "Quanto você recebeu?" ou "Quanto você pagou?", ao informar outro valor. */
  question: string;
  /** Valor previsto, com sinal. */
  amount: number;
}

/**
 * Os avisos das pendências da projeção. `done` são os lançamentos que o store
 * já tem como feitos: o aviso some assim que o store recarrega, sem esperar a
 * projeção nova (e sem deixar o botão de pé para um segundo clique).
 */
export function confirmationNotices(
  items: readonly PendingConfirmation[] | null | undefined,
  done: ReadonlySet<string> = new Set(),
): ConfirmationNotice[] {
  return (items ?? [])
    .filter((item) => !done.has(item.id))
    .map((item) => {
      const income = item.kind === 'income';
      const what = `${item.label} de ${ddmm(item.date)} (${fmtBRL(Math.abs(item.amount))})`;
      return {
        id: item.id,
        text: `${what} ainda não marcado. ${income ? 'Recebeu?' : 'Pagou?'}`,
        action: income ? 'Recebi' : 'Paguei',
        question: income ? 'Quanto você recebeu?' : 'Quanto você pagou?',
        amount: item.amount,
      };
    });
}

/** O valor digitado (sempre positivo) com o sinal do lançamento: conta continua saída. */
export function withSignOf(expected: number, typed: number): number {
  return expected < 0 ? -Math.abs(typed) : Math.abs(typed);
}

/**
 * "Recebi"/"Paguei": marca o lançamento como feito pelo fluxo de sempre
 * (`store.markDone` → POST /transactions/{id}/mark-done, que já recarrega
 * lançamentos e cartões) e, com o sim do servidor, pede a projeção de novo.
 * Se falhar, o store já avisa o erro e o aviso continua na tela. `amount` é o
 * valor real, com sinal, quando foi diferente do previsto.
 */
export function confirmPending(
  id: string,
  deps: { markDone: (id: string, amount?: number) => Observable<unknown>; reload: () => void },
  amount?: number,
): Subscription {
  return deps.markDone(id, amount).subscribe({ next: () => deps.reload(), error: () => {} });
}

/** Dica do termo "Salários" da projeção, explicando a parte atrasada quando há. */
export function incomeTipFor(
  horizon: Pick<HorizonProjection, 'end' | 'overdueIncomes' | 'overdueIncomeCount'>,
): string {
  const base = `Salários e outras entradas agendadas até ${ddmm(horizon.end)}, somados ao saldo de hoje`;
  const count = horizon.overdueIncomeCount;
  if (!count) return base;
  const late =
    count === 1
      ? 'de uma entrada atrasada que ainda não foi marcada como recebida'
      : `de ${count} entradas atrasadas que ainda não foram marcadas como recebidas`;
  return `${base}. Inclui ${fmtBRL(horizon.overdueIncomes)} ${late}`;
}
