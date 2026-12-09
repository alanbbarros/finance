/**
 * Salário (contracheque) — modelo e cálculos puros.
 *
 * Rotina do usuário: recebe de 15 em 15 dias. No dia 15 cai um adiantamento
 * (percentual do líquido ou do bruto) e no fim do mês cai o restante, já com
 * todos os descontos (INSS, IRRF, consignado...).
 *
 * INSS/IRRF podem ser estimados pelas tabelas de 2026 ou digitados exatamente
 * como aparecem no contracheque.
 */

export type SalaryDeductionKind = 'inss' | 'irrf' | 'consignado' | 'beneficio' | 'outro';
export type AdvanceBase = 'liquido' | 'bruto';

export interface SalaryLine {
  id: string;
  label: string;
  amount: number;
  /** Só para descontos. */
  kind?: SalaryDeductionKind;
}

export interface SalaryProfile {
  employer: string;
  role: string;
  /** Salário base (bruto) do contracheque. */
  gross: number;
  /** Outros proventos tributáveis (adicionais, horas extras, gratificações...). */
  earnings: SalaryLine[];
  /** Descontos além de INSS/IRRF quando `autoTaxes` está ligado. */
  deductions: SalaryLine[];
  /** true = INSS e IRRF estimados pelas tabelas; false = valores do contracheque. */
  autoTaxes: boolean;
  /** Valores manuais de INSS/IRRF (usados quando `autoTaxes` = false). */
  inss: number;
  irrf: number;
  dependents: number;
  advance: {
    percent: number;
    base: AdvanceBase;
    day: number;
  };
  finalDay: number;
  /** Exceções de um mês específico (férias, afastamento, valor já conhecido). */
  adjustments: SalaryMonthAdjustment[];
  /** Recorrências geradas a partir deste perfil (para manter em sincronia). */
  advanceRecurringId: string | null;
  finalRecurringId: string | null;
  updatedAt?: string;
}

export interface SalaryMonthAdjustment {
  id: string;
  /** YYYY-MM */
  month: string;
  /** Dias trabalhados no mês (proporcionaliza o adiantamento). null = 30. */
  workedDays: number | null;
  /** Valor exato do adiantamento, quando já se sabe. */
  advanceOverride: number | null;
  /** Valor exato do saldo do fim do mês, quando já se sabe. */
  finalOverride: number | null;
  note: string;
}

export interface SalaryPayment {
  kind: 'advance' | 'final';
  /** YYYY-MM-DD */
  date: string;
  month: string;
  amount: number;
  adjusted: boolean;
  note: string;
}

export interface SalaryDeductionRow {
  id: string;
  label: string;
  amount: number;
  kind: SalaryDeductionKind;
  /** Calculado pelas tabelas (não digitado). */
  estimated: boolean;
  /** Fração do total de proventos. */
  share: number;
}

export interface SalaryBreakdown {
  gross: number;
  extraEarnings: number;
  totalEarnings: number;
  inss: number;
  irrf: number;
  deductions: SalaryDeductionRow[];
  totalDeductions: number;
  net: number;
  /** Líquido ÷ proventos. */
  netShare: number;
  advance: number;
  final: number;
  /** Alíquota efetiva de INSS + IRRF sobre os proventos. */
  effectiveTaxRate: number;
}

export function emptySalaryProfile(): SalaryProfile {
  return {
    employer: '',
    role: '',
    gross: 0,
    earnings: [],
    deductions: [],
    autoTaxes: true,
    inss: 0,
    irrf: 0,
    dependents: 0,
    advance: { percent: 40, base: 'liquido', day: 15 },
    finalDay: 30,
    adjustments: [],
    advanceRecurringId: null,
    finalRecurringId: null,
  };
}

/** Normaliza um documento vindo da API (campos ausentes de versões antigas). */
export function normalizeSalaryProfile(raw: Partial<SalaryProfile> | null | undefined): SalaryProfile {
  const base = emptySalaryProfile();
  if (!raw) return base;
  return {
    ...base,
    ...raw,
    earnings: Array.isArray(raw.earnings) ? raw.earnings.map(cleanLine) : [],
    deductions: Array.isArray(raw.deductions) ? raw.deductions.map(cleanLine) : [],
    advance: { ...base.advance, ...(raw.advance ?? {}) },
    adjustments: Array.isArray(raw.adjustments)
      ? raw.adjustments.map((a) => ({
          id: a.id || newLineId(),
          month: a.month ?? '',
          workedDays: a.workedDays ?? null,
          advanceOverride: a.advanceOverride ?? null,
          finalOverride: a.finalOverride ?? null,
          note: a.note ?? '',
        }))
      : [],
  };
}

function cleanLine(l: SalaryLine): SalaryLine {
  return { id: l.id || newLineId(), label: l.label ?? '', amount: num(l.amount), ...(l.kind ? { kind: l.kind } : {}) };
}

export function newLineId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** Arredonda centavos "meio pra cima" como a folha (absorve ruído de ponto flutuante). */
const round2 = (v: number) => Math.round(v * 100 + 1e-6) / 100;
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// ─── Tabelas 2026 ────────────────────────────────────────────────────────────

/**
 * INSS 2026 (Portaria MPS/MF 13/2026), pelo método da folha: alíquota da faixa
 * × base − parcela a deduzir. Com as parcelas a deduzir arredondadas
 * como nas folhas de pagamento.
 */
export const INSS_2026 = [
  { upTo: 1621.0, rate: 0.075, deduct: 0 },
  { upTo: 2902.84, rate: 0.09, deduct: 24.32 },
  { upTo: 4354.27, rate: 0.12, deduct: 111.41 },
  { upTo: 8475.55, rate: 0.14, deduct: 198.5 },
] as const;

/** IRRF mensal (tabela progressiva vigente desde mai/2025). */
export const IRRF_TABLE = [
  { upTo: 2428.8, rate: 0, deduct: 0 },
  { upTo: 2826.65, rate: 0.075, deduct: 182.16 },
  { upTo: 3751.05, rate: 0.15, deduct: 394.16 },
  { upTo: 4664.68, rate: 0.225, deduct: 675.49 },
  { upTo: Infinity, rate: 0.275, deduct: 908.73 },
] as const;

export const IRRF_DEPENDENT_DEDUCTION = 189.59;
export const IRRF_SIMPLIFIED_DEDUCTION = 607.2;

export function calcInss(base: number): number {
  if (base <= 0) return 0;
  const top = INSS_2026[INSS_2026.length - 1];
  const capped = Math.min(base, top.upTo);
  const band = INSS_2026.find((b) => capped <= b.upTo) ?? top;
  return round2(capped * band.rate - band.deduct);
}

/**
 * IRRF mensal 2026 (Lei 15.270/2025): tabela progressiva, depois o redutor —
 * zera o imposto até R$ 5.000 de rendimento tributável e diminui linearmente
 * até R$ 7.350. Usa a dedução que for maior: legal (INSS + dependentes) ou
 * desconto simplificado.
 */
export function calcIrrf(taxable: number, inss: number, dependents = 0): number {
  if (taxable <= 0) return 0;
  const legal = inss + Math.max(0, dependents) * IRRF_DEPENDENT_DEDUCTION;
  const base = taxable - Math.max(legal, IRRF_SIMPLIFIED_DEDUCTION);
  const band = IRRF_TABLE.find((b) => base <= b.upTo) ?? IRRF_TABLE[IRRF_TABLE.length - 1];
  const tax = Math.max(0, base * band.rate - band.deduct);

  let reducer = 0;
  if (taxable <= 5000) reducer = Math.min(tax, 312.89);
  else if (taxable <= 7350) reducer = Math.max(0, 978.62 - 0.133145 * taxable);

  return round2(Math.max(0, tax - reducer));
}

// ─── Composição ──────────────────────────────────────────────────────────────

export const DEDUCTION_KIND_LABEL: Record<SalaryDeductionKind, string> = {
  inss: 'INSS',
  irrf: 'IRRF',
  consignado: 'Consignado',
  beneficio: 'Benefício',
  outro: 'Outro',
};

export function salaryBreakdown(p: SalaryProfile): SalaryBreakdown {
  const gross = Math.max(0, num(p.gross));
  const extraEarnings = round2(p.earnings.reduce((s, l) => s + Math.max(0, num(l.amount)), 0));
  const totalEarnings = round2(gross + extraEarnings);

  const inss = p.autoTaxes ? calcInss(totalEarnings) : round2(Math.max(0, num(p.inss)));
  const irrf = p.autoTaxes ? calcIrrf(totalEarnings, inss, p.dependents) : round2(Math.max(0, num(p.irrf)));

  const share = (v: number) => (totalEarnings > 0 ? v / totalEarnings : 0);
  const rows: SalaryDeductionRow[] = [];
  if (inss > 0 || p.autoTaxes || totalEarnings > 0) {
    rows.push({ id: 'inss', label: 'INSS', amount: inss, kind: 'inss', estimated: p.autoTaxes, share: share(inss) });
  }
  if (irrf > 0 || p.autoTaxes || totalEarnings > 0) {
    rows.push({ id: 'irrf', label: 'IRRF', amount: irrf, kind: 'irrf', estimated: p.autoTaxes, share: share(irrf) });
  }
  for (const d of p.deductions) {
    const amount = round2(Math.max(0, num(d.amount)));
    rows.push({
      id: d.id,
      label: d.label || DEDUCTION_KIND_LABEL[d.kind ?? 'outro'],
      amount,
      kind: d.kind ?? 'outro',
      estimated: false,
      share: share(amount),
    });
  }

  const totalDeductions = round2(rows.reduce((s, r) => s + r.amount, 0));
  const net = round2(totalEarnings - totalDeductions);
  const advanceBase = p.advance.base === 'bruto' ? gross : net;
  const pct = Math.min(100, Math.max(0, num(p.advance.percent)));
  const advance = round2((Math.max(0, advanceBase) * pct) / 100);
  const final = round2(net - advance);

  return {
    gross,
    extraEarnings,
    totalEarnings,
    inss,
    irrf,
    deductions: rows,
    totalDeductions,
    net,
    netShare: share(net),
    advance,
    final,
    effectiveTaxRate: share(inss + irrf),
  };
}

/** Rótulos das entradas geradas na agenda. */
export const SALARY_ADVANCE_LABEL = 'Adiantamento salarial';
export const SALARY_FINAL_LABEL = 'Salário';
export const SALARY_CATEGORY = 'salary';

// ─── Calendário de recebimentos ──────────────────────────────────────────────

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Mesma regra do backend (RecurringMaterializationService): dias < 28 caem no
 * próprio dia; 28+ viram "fim do mês" e recuam para o último dia útil.
 */
export function paymentDate(year: number, month0: number, day: number): Date {
  const last = new Date(year, month0 + 1, 0).getDate();
  const date = new Date(year, month0, Math.min(day, last));
  if (day < 28) return date;
  while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() - 1);
  return date;
}

/** Adiantamento e saldo de um mês, já com as exceções daquele mês. */
export function monthPayments(p: SalaryProfile, month: string, b = salaryBreakdown(p)) {
  const adj = p.adjustments.find((a) => a.month === month) ?? null;
  const days = Math.min(30, Math.max(0, adj?.workedDays ?? 30));
  const base = p.advance.base === 'bruto' ? b.gross : b.net;
  const pct = Math.min(100, Math.max(0, num(p.advance.percent)));
  const advance =
    adj?.advanceOverride != null
      ? round2(adj.advanceOverride)
      : round2((((Math.max(0, base) * pct) / 100) * days) / 30);
  // Sem valor exato, o mês fecha no líquido de sempre: o que não veio no dia 15 vem no fim.
  const final = adj?.finalOverride != null ? round2(adj.finalOverride) : round2(b.net - advance);
  return { advance, final, adjustment: adj };
}

/** Recebimentos entre `from` e `from + days` (padrão: 90 dias, a janela da agenda). */
export function upcomingSalaryPayments(p: SalaryProfile, from: Date, days = 90): SalaryPayment[] {
  if (p.gross <= 0) return [];
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = new Date(start);
  end.setDate(end.getDate() + days);
  const b = salaryBreakdown(p);
  const out: SalaryPayment[] = [];
  for (let y = start.getFullYear(), m = start.getMonth(); new Date(y, m, 1) <= end; m === 11 ? (y++, (m = 0)) : m++) {
    const month = `${y}-${String(m + 1).padStart(2, '0')}`;
    const mp = monthPayments(p, month, b);
    const note = mp.adjustment?.note ?? '';
    const advAdjusted = !!mp.adjustment && (mp.adjustment.workedDays != null || mp.adjustment.advanceOverride != null);
    const finAdjusted = !!mp.adjustment && mp.adjustment.finalOverride != null;
    const entries: [SalaryPayment['kind'], Date, number, boolean][] = [
      ['advance', paymentDate(y, m, p.advance.day), mp.advance, advAdjusted],
      ['final', paymentDate(y, m, p.finalDay), mp.final, finAdjusted || advAdjusted],
    ];
    for (const [kind, date, amount, adjusted] of entries) {
      if (date >= start && date <= end) out.push({ kind, date: iso(date), month, amount, adjusted, note });
    }
  }
  return out.sort((a, z) => a.date.localeCompare(z.date));
}
