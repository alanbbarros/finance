import { Injectable, computed, signal } from '@angular/core';
import { dateForDay, daysInMonth, firstWeekday } from '../data/finance.data';

@Injectable({ providedIn: 'root' })
export class CalendarService {
  private readonly now = new Date();
  readonly selectedMonth = signal(this.toMonthKey(this.now));

  readonly monthLabel = computed(() => {
    const [year, month] = this.selectedMonth().split('-').map(Number);
    return new Date(year, month - 1, 1).toLocaleDateString('pt-BR', {
      month: 'long',
      year: 'numeric',
    });
  });

  readonly daysInMonth = computed(() => daysInMonth(this.selectedMonth()));
  readonly firstWeekday = computed(() => firstWeekday(this.selectedMonth()));
  readonly todayDay = computed(() => {
    const selected = this.selectedMonth();
    const current = this.toMonthKey(this.now);
    if (selected === current) return this.now.getDate();
    return selected < current ? this.daysInMonth() : 0;
  });

  /** Lido na hora: com o app aberto de um dia para o outro, os formulários já abrem com a data certa. */
  today(): string {
    return this.toDateKey(new Date());
  }

  dateForDay(day: number): string {
    return dateForDay(this.selectedMonth(), day);
  }

  nextMonth(): void {
    this.shiftMonth(1);
  }

  prevMonth(): void {
    this.shiftMonth(-1);
  }

  private shiftMonth(delta: number): void {
    const [year, month] = this.selectedMonth().split('-').map(Number);
    this.selectedMonth.set(this.toMonthKey(new Date(year, month - 1 + delta, 1)));
  }

  private toMonthKey(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  private toDateKey(date: Date): string {
    return `${this.toMonthKey(date)}-${String(date.getDate()).padStart(2, '0')}`;
  }
}
