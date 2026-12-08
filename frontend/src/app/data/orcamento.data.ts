import { EnvelopePriority } from './budget-plan';

/**
 * Modelo persistido do plano de orcamento (espelha a API /budget-plans).
 * Receitas/fixos/metas continuam no payload por compatibilidade — a tela
 * atual deriva a base do mes dos dados reais e usa `receitas` apenas como
 * fallback manual de renda em meses sem lancamentos previstos.
 */

export interface Receita {
  id: number;
  label: string;
  amount: number;
  day: number;
  recurrent: boolean;
}

export interface Fixo {
  id: number;
  label: string;
  amount: number;
  day: number;
  category: string;
}

export interface Categoria {
  id: string;
  label: string;
  amount: number;
  color: string;
  icon: string;
  priority: EnvelopePriority;
}

export interface Meta {
  id: number;
  label: string;
  contribuicao: number;
  target: number;
  current: number;
}

export interface BudgetState {
  receitas: Receita[];
  fixos: Fixo[];
  categorias: Categoria[];
  metas: Meta[];
}

export interface CategoryCatalogItem {
  slug: string;
  label: string;
  kind: 'income' | 'expense';
  tone: string;
  archived?: boolean;
}

export function categoryColorForTone(tone: string): string {
  return (
    {
      positive: 'var(--positive)',
      food: 'oklch(0.62 0.14 72)',
      transport: 'oklch(0.58 0.14 38)',
      home: 'oklch(0.55 0.08 240)',
      health: 'oklch(0.58 0.12 342)',
      leisure: 'oklch(0.55 0.14 298)',
      card: 'oklch(0.50 0.10 250)',
      debt: 'oklch(0.50 0.12 30)',
      misc: 'var(--muted)',
    }[tone] ?? 'var(--muted)'
  );
}

/** Prioridade sugerida ao criar um envelope novo, pelo tom da categoria. */
export function defaultPriorityForTone(tone: string): EnvelopePriority {
  if (['food', 'home', 'health', 'transport', 'debt'].includes(tone)) return 'essencial';
  if (tone === 'leisure') return 'superfluo';
  return 'flexivel';
}

export function budgetCategoriesFromCatalog(categories: CategoryCatalogItem[]): Categoria[] {
  return categories
    .filter((c) => c.kind === 'expense' && !c.archived)
    .map((c) => ({
      id: c.slug,
      label: c.label,
      amount: 0,
      color: categoryColorForTone(c.tone),
      icon: 'dot',
      priority: defaultPriorityForTone(c.tone),
    }));
}

export function emptyBudget(categories: Categoria[] = []): BudgetState {
  return {
    receitas: [],
    fixos: [],
    categorias: categories,
    metas: [],
  };
}
