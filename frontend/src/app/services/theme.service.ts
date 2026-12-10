import { Injectable, effect, signal } from '@angular/core';

export type Theme = 'light' | 'dark';
export type Palette = 'graphite' | 'forest' | 'rust';
export type Density = 'comfortable' | 'compact';

const KEY = 'finance.ui';

interface Stored {
  theme?: Theme;
  palette?: Palette;
  density?: Density;
}

function readStored(): Stored {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : {};
  } catch {
    return {};
  }
}

/** Sem preferência salva (ex.: primeiro acesso pelo celular), segue o tema do aparelho. */
function systemTheme(): Theme {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Cor da barra do navegador no celular: o fundo da página em cada tema. */
const THEME_COLOR: Record<Theme, string> = { light: '#F2EFE8', dark: '#0E1014' };

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly initial = readStored();

  readonly theme = signal<Theme>(this.initial.theme ?? systemTheme());
  readonly palette = signal<Palette>(this.initial.palette ?? 'graphite');
  readonly density = signal<Density>(this.initial.density ?? 'comfortable');

  constructor() {
    effect(() => {
      const el = document.documentElement;
      el.dataset['theme'] = this.theme();
      el.dataset['palette'] = this.palette();
      el.dataset['density'] = this.density();
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[this.theme()]);
      try {
        localStorage.setItem(
          KEY,
          JSON.stringify({
            theme: this.theme(),
            palette: this.palette(),
            density: this.density(),
          }),
        );
      } catch {
        // localStorage unavailable (private mode); ignore.
      }
    });
  }

  toggleTheme(): void {
    this.theme.set(this.theme() === 'light' ? 'dark' : 'light');
  }
}
