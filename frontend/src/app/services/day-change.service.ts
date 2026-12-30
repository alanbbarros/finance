import { DOCUMENT, Injectable, inject } from '@angular/core';

/** Modal aberto ou formulário com alteração não salva. */
const UNSAVED = '[role="dialog"], [data-unsaved]';

/**
 * App que ficou aberto de um dia para o outro (tela inicial do celular, aba
 * fixada): ao voltar para ele, recarrega. Sem isso "hoje", os vencimentos e os
 * lançamentos continuariam os de ontem. Se houver algo sendo preenchido, espera
 * a próxima volta.
 */
@Injectable({ providedIn: 'root' })
export class DayChangeService {
  private readonly document = inject(DOCUMENT);
  private readonly openedOn = new Date().toDateString();

  watch(): void {
    this.document.addEventListener('visibilitychange', () => {
      if (this.document.visibilityState !== 'visible') return;
      if (new Date().toDateString() === this.openedOn || this.document.querySelector(UNSAVED)) return;
      this.document.location.reload();
    });
  }
}
