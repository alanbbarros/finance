import { Observable, OperatorFunction, catchError, map, of, scan, startWith, switchMap } from 'rxjs';
import type { HorizonProjection, Projection } from '../../services/api/projection-api.service';

/**
 * Estado da projeção na Visão: a última resposta boa do backend, a janela
 * (em dias) que ela cobre, se há pedido em curso e se o último falhou. Uma
 * falha não apaga a resposta anterior: a tela continua com ela e mostra o
 * aviso com "Tentar novamente".
 */
export interface ProjectionState {
  data: Projection | null;
  days: number | null;
  loading: boolean;
  failed: boolean;
}

/** Antes da primeira resposta já há um pedido a caminho (sai assim que o store carrega). */
export const INITIAL_PROJECTION_STATE: ProjectionState = { data: null, days: null, loading: true, failed: false };

/** Pede a projeção de cada janela (cancelando o pedido anterior) e acumula o estado. */
export function trackProjection(
  fetch: (days: number) => Observable<Projection>,
): OperatorFunction<number, ProjectionState> {
  return (days$) =>
    days$.pipe(
      switchMap((days) =>
        fetch(days).pipe(
          map((data): Partial<ProjectionState> => ({ data, days, loading: false, failed: false })),
          catchError(() => of<Partial<ProjectionState>>({ loading: false, failed: true })),
          startWith<Partial<ProjectionState>>({ loading: true, failed: false }),
        ),
      ),
      scan(
        (state: ProjectionState, patch: Partial<ProjectionState>) => ({ ...state, ...patch }),
        INITIAL_PROJECTION_STATE,
      ),
    );
}

/**
 * A conta da janela que o seletor mostra. Enquanto a resposta guardada for
 * de outra janela (acabou de trocar 30 → 60), null: nada de números da
 * janela anterior sob o rótulo da nova.
 */
export function horizonFor(state: ProjectionState, days: number): HorizonProjection | null {
  return state.data && state.days === days ? state.data.horizon : null;
}
