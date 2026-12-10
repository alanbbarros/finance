import { Observable, OperatorFunction, catchError, map, of, scan, startWith, switchMap } from 'rxjs';
import type { Projection } from '../../services/api/projection-api.service';

/**
 * Estado da projeção na Visão: a última resposta boa do backend e se o
 * último pedido falhou. Uma falha não apaga a resposta anterior: a tela
 * continua com ela e mostra o aviso com "Tentar novamente".
 */
export interface ProjectionState {
  data: Projection | null;
  failed: boolean;
}

export const INITIAL_PROJECTION_STATE: ProjectionState = { data: null, failed: false };

/** Pede a projeção de cada janela (cancelando o pedido anterior) e acumula o estado. */
export function trackProjection(
  fetch: (days: number) => Observable<Projection>,
): OperatorFunction<number, ProjectionState> {
  return (days$) =>
    days$.pipe(
      switchMap((days) =>
        fetch(days).pipe(
          map((data): Partial<ProjectionState> => ({ data, failed: false })),
          catchError(() => of<Partial<ProjectionState>>({ failed: true })),
          startWith<Partial<ProjectionState>>({ failed: false }),
        ),
      ),
      scan(
        (state: ProjectionState, patch: Partial<ProjectionState>) => ({ ...state, ...patch }),
        INITIAL_PROJECTION_STATE,
      ),
    );
}
