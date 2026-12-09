import { describe, expect, it } from 'vitest';
import {
  calcInss,
  calcIrrf,
  emptySalaryProfile,
  monthPayments,
  normalizeSalaryProfile,
  salaryBreakdown,
  upcomingSalaryPayments,
} from './salary';

describe('exemplos calculados à mão', () => {
  it('salário de 6.000,00: INSS na 4ª faixa e IRRF com redutor parcial', () => {
    // INSS: 6000 × 14% − 198,50 = 641,50
    expect(calcInss(6000)).toBe(641.5);
    // IRRF: (6000 − 641,50) × 27,5% − 908,73 = 564,86; redutor 978,62 − 0,133145 × 6000 = 179,75
    expect(calcIrrf(6000, 641.5)).toBe(385.11);
  });

  it('salário de 7.000,00', () => {
    expect(calcInss(7000)).toBe(781.5);
  });

  it('adiantamento = 40% do bruto', () => {
    const p = { ...emptySalaryProfile(), gross: 6000, advance: { percent: 40, base: 'bruto' as const, day: 15 } };
    expect(salaryBreakdown(p).advance).toBe(2400);
  });
});

describe('meses com exceção', () => {
  const profile = () => ({
    ...emptySalaryProfile(),
    gross: 6000,
    advance: { percent: 40, base: 'bruto' as const, day: 15 },
    finalDay: 30,
    adjustments: [
      { id: 'f', month: '2026-12', workedDays: 20, advanceOverride: null, finalOverride: null, note: 'Afastamento' },
    ],
  });

  it('proporcionaliza o adiantamento pelos dias trabalhados e fecha o mês no líquido', () => {
    const p = profile();
    const b = salaryBreakdown(p);
    const dec = monthPayments(p, '2026-12');
    expect(dec.advance).toBe(1600);
    expect(dec.advance + dec.final).toBeCloseTo(b.net, 2);
    expect(monthPayments(p, '2027-01').advance).toBe(2400);
  });

  it('valores exatos sobrescrevem o cálculo', () => {
    const p = profile();
    p.adjustments[0].finalOverride = 1000;
    expect(monthPayments(p, '2026-12').final).toBe(1000);
  });

  it('lista os recebimentos dos próximos 90 dias com fim de mês em dia útil', () => {
    const list = upcomingSalaryPayments(profile(), new Date(2026, 11, 1));
    expect(list.map((x) => x.date)).toEqual([
      '2026-12-15',
      '2026-12-30',
      '2027-01-15',
      '2027-01-29',
      '2027-02-15',
      '2027-02-26',
    ]);
    expect(list[0].adjusted).toBe(true);
    expect(list[2].adjusted).toBe(false);
  });
});

describe('calcInss (2026)', () => {
  it('aplica 7,5% na primeira faixa', () => {
    expect(calcInss(1621)).toBeCloseTo(121.58, 2);
  });

  it('é progressivo por faixa', () => {
    // 3000 → 1621×7,5% + (2902,84−1621)×9% + (3000−2902,84)×12%
    expect(calcInss(3000)).toBeCloseTo(121.58 + 115.37 + 11.66, 1);
  });

  it('respeita o teto', () => {
    expect(calcInss(20000)).toBe(calcInss(8475.55));
    expect(calcInss(8475.55)).toBeCloseTo(988.09, 1);
  });
});

describe('calcIrrf (2026)', () => {
  it('zera até R$ 5.000 de rendimento', () => {
    expect(calcIrrf(5000, calcInss(5000))).toBe(0);
  });

  it('aplica redutor parcial entre 5 mil e 7.350', () => {
    const inss = calcInss(6000);
    const semRedutor = (6000 - inss) * 0.275 - 908.73;
    const redutor = 978.62 - 0.133145 * 6000;
    expect(calcIrrf(6000, inss)).toBeCloseTo(semRedutor - redutor, 1);
  });

  it('sem redutor acima de 7.350', () => {
    const inss = calcInss(10000);
    expect(calcIrrf(10000, inss)).toBeCloseTo((10000 - inss) * 0.275 - 908.73, 1);
  });

  it('dependentes reduzem a base', () => {
    const inss = calcInss(10000);
    expect(calcIrrf(10000, inss, 2)).toBeLessThan(calcIrrf(10000, inss, 0));
  });
});

describe('salaryBreakdown', () => {
  it('divide em adiantamento de 40% do líquido e saldo', () => {
    const p = {
      ...emptySalaryProfile(),
      gross: 5000,
      autoTaxes: false,
      inss: 500,
      irrf: 0,
      deductions: [{ id: 'c', label: 'Consignado', amount: 1000, kind: 'consignado' as const }],
    };
    const b = salaryBreakdown(p);
    expect(b.net).toBe(3500);
    expect(b.advance).toBe(1400);
    expect(b.final).toBe(2100);
    expect(b.advance + b.final).toBe(b.net);
  });

  it('adiantamento sobre o bruto quando configurado', () => {
    const p = {
      ...emptySalaryProfile(),
      gross: 5000,
      autoTaxes: false,
      advance: { percent: 40, base: 'bruto' as const, day: 15 },
    };
    expect(salaryBreakdown(p).advance).toBe(2000);
  });

  it('soma proventos extras antes dos impostos', () => {
    const p = { ...emptySalaryProfile(), gross: 4000, earnings: [{ id: 'a', label: 'Adicional', amount: 1000 }] };
    const b = salaryBreakdown(p);
    expect(b.totalEarnings).toBe(5000);
    expect(b.inss).toBe(calcInss(5000));
  });

  it('normaliza documentos antigos/incompletos', () => {
    const p = normalizeSalaryProfile({ gross: 3000 } as never);
    expect(p.advance.percent).toBe(40);
    expect(p.deductions).toEqual([]);
  });
});
