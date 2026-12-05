import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';
import { Currency, CurrencyKind, SignDisplay } from '../models/money.models';
import { formatMoney, formatRate } from './money.util';

/**
 * The currency dictionary with the rates the server last fetched.
 *
 * GET /api/Currencies → Currency[]
 *
 * Owned here rather than by `AccountsService` because anything that renders an
 * amount needs the currency's kind (fiat/crypto) to pick the number of
 * decimals — not just the accounts page.
 */
@Injectable({ providedIn: 'root' })
export class CurrenciesService {
  private readonly apiUrl = environment.apiUrl;
  private readonly http = inject(HttpClient);

  readonly currencies = signal<Currency[]>([]);

  /** Look up by code: `byCode().get('USD')`. */
  readonly byCode = computed(() => {
    const map = new Map<string, Currency>();
    for (const c of this.currencies()) map.set(c.code, c);
    return map;
  });

  load(): void {
    this.http.get<Currency[]>(`${this.apiUrl}/api/Currencies`)
      .subscribe(list => this.currencies.set(list));
  }

  /** Unknown codes fall back to fiat — two decimals is the safer default. */
  kindOf(code: string): CurrencyKind {
    return this.byCode().get(code)?.kind ?? 'fiat';
  }

  /** Format an amount in `code`, picking the decimals from the currency kind. */
  format(value: number, code: string, sign: SignDisplay = 'auto'): string {
    return formatMoney(value, code, this.kindOf(code), sign);
  }

  /** `1 USD ≈ 78,50 ₽` for a known currency, a notice for one without a rate. */
  rateLabel(code: string): string {
    const currency = this.byCode().get(code);
    return formatRate(code, currency?.rateToRub ?? null, currency?.nominal ?? 1);
  }
}
