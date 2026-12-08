import { Directive, ElementRef, HostListener, forwardRef, inject } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

/**
 * Bank-style currency input. Digits are typed from the cents end:
 * "1"     -> R$ 0,01
 * "25"    -> R$ 0,25
 * "250"   -> R$ 2,50
 * "12345" -> R$ 123,45
 *
 * Internally stores cents as an integer. Emits the monetary value (e.g. 2.50)
 * via ControlValueAccessor so it plays nicely with [(ngModel)].
 */
@Directive({
  selector: 'input[appCurrencyInput]',
  standalone: true,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => CurrencyInputDirective),
      multi: true,
    },
  ],
})
export class CurrencyInputDirective implements ControlValueAccessor {
  private readonly host = inject(ElementRef<HTMLInputElement>);
  private cents = 0;
  private onChange: (value: number) => void = () => {};
  private onTouched: () => void = () => {};

  writeValue(value: number | null | undefined): void {
    const v = Number(value);
    this.cents = Number.isFinite(v) ? Math.round(v * 100) : 0;
    this.render();
  }

  registerOnChange(fn: (value: number) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.host.nativeElement.disabled = disabled;
  }

  @HostListener('focus')
  onFocus(): void {
    // Caret to end so user always types into cents position.
    requestAnimationFrame(() => {
      const el = this.host.nativeElement;
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  }

  @HostListener('blur')
  onBlur(): void {
    this.onTouched();
  }

  @HostListener('keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === 'Backspace') {
      event.preventDefault();
      this.cents = Math.floor(this.cents / 10);
      this.emit();
      return;
    }
    if (event.key === 'Delete') {
      event.preventDefault();
      this.cents = 0;
      this.emit();
      return;
    }
    if (/^\d$/.test(event.key)) {
      event.preventDefault();
      const next = this.cents * 10 + Number(event.key);
      // Cap at 999.999.999,99 to avoid overflow / weird formatting.
      if (next > 99_999_999_999) return;
      this.cents = next;
      this.emit();
      return;
    }
    // Allow tab / arrows / shortcuts; block everything else.
    const allowed = ['Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', 'Escape'];
    if (!allowed.includes(event.key)) event.preventDefault();
  }

  @HostListener('paste', ['$event'])
  onPaste(event: ClipboardEvent): void {
    event.preventDefault();
    const text = event.clipboardData?.getData('text') ?? '';
    const digits = text.replace(/\D/g, '');
    if (!digits) return;
    const parsed = Number(digits);
    if (!Number.isFinite(parsed)) return;
    this.cents = Math.min(parsed, 99_999_999_999);
    this.emit();
  }

  @HostListener('input')
  onInput(): void {
    // Re-render any browser autofill / inline editing back to canonical form.
    this.render();
  }

  private emit(): void {
    this.render();
    this.onChange(this.cents / 100);
  }

  private render(): void {
    const el = this.host.nativeElement;
    el.value = this.format(this.cents);
    if (document.activeElement === el) {
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }

  private format(cents: number): string {
    const value = cents / 100;
    return value.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
}
