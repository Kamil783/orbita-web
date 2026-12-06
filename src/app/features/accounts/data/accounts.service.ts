import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { environment } from '../../../../environments/environment';
import { describeHttpError } from '../../../shared/data/http-error.util';
import {
  Account,
  BalanceSnapshot,
  AccountsTotal,
  AccountTransaction,
  AccountTransfer,
  CreateAccountAdjustmentDto,
  CreateAccountDto,
  CreateAccountTransactionDto,
  CreateAccountTransferDto,
  PagedResult,
  TransactionAnalytics,
  TransactionQuery,
  UpdateAccountDto,
  UpdateAccountTransactionDto,
} from '../models/account.models';

/**
 * API endpoints:
 *
 * GET    /api/Accounts?includeArchived      → Account[]            Team's accounts; archived hidden by default.
 * POST   /api/Accounts                      → Account              Body: CreateAccountDto.
 * PATCH  /api/Accounts/:id                   → Account              Body: UpdateAccountDto (name / includeInTotal / isArchived).
 *                                                                   A different currency or balance is rejected with 409.
 * DELETE /api/Accounts/:id                   → void                 409 once the account has operations or bindings.
 *
 * GET    /api/Accounts/default               → Account              The caller's default account, created on first call.
 * PUT    /api/Accounts/default               → Account              Body: { accountId }.
 *
 * GET    /api/Accounts/total                 → AccountsTotal        Per-account RUB conversion + totalRub, which counts
 *                                                                   only non-archived accounts with includeInTotal.
 *
 * GET    /api/Accounts/transactions          → AccountTransaction[] Server-side filtering, see TransactionQuery.
 * GET    /api/Accounts/transactions/page     → PagedResult<…>       Same filter + page / pageSize.
 * GET    /api/Accounts/analytics             → TransactionAnalytics Cash flow from the frozen RUB values.
 * POST   /api/Accounts/transactions          → AccountTransaction   Body: CreateAccountTransactionDto.
 * PATCH  /api/Accounts/transactions/:id      → AccountTransaction   Body: UpdateAccountTransactionDto.
 * DELETE /api/Accounts/transactions/:id?version=
 *
 * POST   /api/Accounts/transfers             → AccountTransfer      Two legs created atomically.
 * POST   /api/Accounts/:id/adjustments       → AccountTransaction   Signed balance correction.
 *
 * The three money-creating commands are idempotent: every call carries an
 * `Idempotency-Key`, so a retry after a dropped response cannot post twice.
 */
@Injectable({ providedIn: 'root' })
export class AccountsService {
  private readonly apiUrl = environment.apiUrl;
  private readonly http = inject(HttpClient);

  // ─── Server state ───
  readonly accounts = signal<Account[]>([]);
  private readonly directory = signal<Account[]>([]);
  readonly total = signal<AccountsTotal | null>(null);
  /** The caller's default account — the one preselected when posting money. */
  readonly defaultAccount = signal<Account | null>(null);

  /**
   * The whole ledger, unfiltered. The finance page's charts and wallet tabs
   * slice it client-side, the way they did before the ledger merge; the
   * accounts page uses the paged and aggregated endpoints instead.
   */
  readonly transactions = signal<AccountTransaction[]>([]);

  /** View preference: whether archived accounts are listed. Not server state. */
  readonly includeArchived = signal(false);

  /**
   * Bumped after every successful money change. Views that keep their own slice
   * of the ledger — a filtered page, an analytics summary — depend on it and
   * reload, instead of this service trying to patch collections it cannot see.
   */
  readonly revision = signal(0);

  // ─── Computed ───

  readonly byId = computed(() => {
    const map = new Map<string, Account>();
    for (const a of [...this.directory(), ...this.accounts()]) map.set(a.id, a);
    return map;
  });

  /** Accounts that can receive new operations: not archived. */
  readonly postable = computed(() => this.accounts().filter(a => !a.isArchived));

  readonly totalRub = computed(() => this.total()?.totalRub ?? 0);

  /** How many accounts actually contribute to `totalRub`. */
  readonly countedIn = computed(() =>
    (this.total()?.items ?? []).filter(i => i.includeInTotal && !i.isArchived && i.convertedRub != null).length,
  );

  // ─── Loaders ───

  loadAccounts(): void {
    const url = `${this.apiUrl}/api/Accounts?includeArchived=true`;
    this.http.get<Account[]>(url).subscribe(list => {
      this.directory.set(list);
      this.accounts.set(this.includeArchived() ? list : list.filter(a => !a.isArchived));
    });
  }

  /**
   * Opt in to keeping the whole ledger in `transactions`: every `refresh()`
   * from now on reloads it. Pages that never call this pay nothing.
   */
  trackLedger(): void {
    this.tracksLedger = true;
  }

  private tracksLedger = false;

  private loadTransactions(): void {
    this.http.get<AccountTransaction[]>(`${this.apiUrl}/api/Accounts/transactions`)
      .subscribe(list => this.transactions.set(list));
  }

  loadTotal(): void {
    this.http.get<AccountsTotal>(`${this.apiUrl}/api/Accounts/total`)
      .subscribe(total => this.total.set(total));
  }

  loadBalanceHistory(onResult: (items: BalanceSnapshot[]) => void, onError: (message: string) => void) {
    return this.http.get<BalanceSnapshot[]>(`${this.apiUrl}/api/Accounts/balance-history`, { params: { take: '24' } })
      .subscribe({ next: onResult, error: err => onError(messageOf(err)) });
  }

  loadDefaultAccount(): void {
    this.http.get<Account>(`${this.apiUrl}/api/Accounts/default`)
      .subscribe(account => this.defaultAccount.set(account));
  }

  /** One call to refresh everything the balances depend on. */
  refresh(): void {
    this.loadAccounts();
    this.loadTotal();
    if (this.tracksLedger) this.loadTransactions();
  }

  setIncludeArchived(include: boolean): void {
    this.includeArchived.set(include);
    this.loadAccounts();
  }

  // ─── Account CRUD ───

  createAccount(
    dto: CreateAccountDto,
    onSuccess?: (created: Account) => void,
    onError?: (message: string) => void,
  ): void {
    this.http.post<Account>(`${this.apiUrl}/api/Accounts`, dto).subscribe({
      next: created => {
        this.accounts.update(list => [...list, created]);
        this.loadTotal();
        onSuccess?.(created);
      },
      error: err => onError?.(messageOf(err)),
    });
  }

  /**
   * Patch the editable metadata. `onError` receives the server's message so the
   * caller can surface a 409 ("account in use", "balance is not zero") instead
   * of silently reverting.
   */
  updateAccount(
    id: string,
    dto: UpdateAccountDto,
    onError?: (message: string) => void,
    onSuccess?: (updated: Account) => void,
  ): void {
    const backup = this.accounts();
    this.accounts.update(list => list.map(a => a.id === id ? { ...a, ...dto } : a));

    this.http.patch<Account>(`${this.apiUrl}/api/Accounts/${id}`, dto).subscribe({
      next: updated => {
        this.accounts.update(list => list.map(a => a.id === id ? updated : a));
        this.loadTotal();
        // Archiving changes whether the account belongs in the current list at
        // all, so the filtered collection has to come back from the server.
        if (dto.isArchived !== undefined) this.loadAccounts();
        onSuccess?.(updated);
      },
      error: err => {
        this.accounts.set(backup);
        onError?.(messageOf(err));
      },
    });
  }

  deleteAccount(id: string, onError?: (message: string) => void, onSuccess?: () => void): void {
    const backup = this.accounts();
    this.accounts.update(list => list.filter(a => a.id !== id));

    this.http.delete(`${this.apiUrl}/api/Accounts/${id}`).subscribe({
      next: () => {
        this.loadTotal();
        // Only accounts without history can be deleted.
        this.revision.update(v => v + 1);
        onSuccess?.();
      },
      error: err => {
        this.accounts.set(backup);
        onError?.(messageOf(err));
      },
    });
  }

  setDefaultAccount(accountId: string, onError?: (message: string) => void): void {
    this.http.put<Account>(`${this.apiUrl}/api/Accounts/default`, { accountId }).subscribe({
      next: account => {
        this.defaultAccount.set(account);
        this.refresh();
      },
      error: err => onError?.(messageOf(err)),
    });
  }

  // ─── Operations ───

  loadTransactionPage(
    query: TransactionQuery,
    page: number,
    pageSize: number,
    onResult: (result: PagedResult<AccountTransaction>) => void,
    onError?: (message: string) => void,
  ) {
    const params = { ...toParams(query), page: String(page), pageSize: String(pageSize) };
    return this.http.get<PagedResult<AccountTransaction>>(`${this.apiUrl}/api/Accounts/transactions/page`, { params })
      .subscribe({ next: onResult, error: err => onError?.(messageOf(err)) });
  }

  loadAnalytics(query: TransactionQuery, onResult: (result: TransactionAnalytics) => void, onError?: (message: string) => void) {
    return this.http.get<TransactionAnalytics>(`${this.apiUrl}/api/Accounts/analytics`, { params: toParams(query) })
      .subscribe({ next: onResult, error: err => onError?.(messageOf(err)) });
  }

  createTransaction(
    dto: CreateAccountTransactionDto,
    onSuccess?: (created: AccountTransaction) => void,
    onError?: (message: string) => void,
  ): void {
    this.http.post<AccountTransaction>(`${this.apiUrl}/api/Accounts/transactions`, dto, idempotent())
      .subscribe({
        next: created => {
          // Server atomically adjusts Account.Balance — refresh local view.
          this.refresh();
          this.revision.update(v => v + 1);
          onSuccess?.(created);
        },
        error: err => onError?.(messageOf(err)),
      });
  }

  /**
   * Only `expense` and `income` operations are editable; the server answers 409
   * for a transfer or an adjustment, and for a stale `version`.
   */
  updateTransaction(
    id: string,
    dto: UpdateAccountTransactionDto,
    onSuccess?: () => void,
    onError?: (message: string) => void,
  ): void {
    this.http.patch<AccountTransaction>(`${this.apiUrl}/api/Accounts/transactions/${id}`, dto)
      .subscribe({
        next: () => {
          // Amount may have changed → balance shifted; refresh.
          this.refresh();
          this.revision.update(v => v + 1);
          onSuccess?.();
        },
        error: err => onError?.(messageOf(err)),
      });
  }

  deleteTransaction(
    id: string,
    version: number,
    onSuccess?: () => void,
    onError?: (message: string) => void,
  ): void {
    this.http.delete(`${this.apiUrl}/api/Accounts/transactions/${id}?version=${version}`)
      .subscribe({
        next: () => {
          this.refresh();
          this.revision.update(v => v + 1);
          onSuccess?.();
        },
        error: err => onError?.(messageOf(err)),
      });
  }

  createAdjustment(
    accountId: string,
    dto: CreateAccountAdjustmentDto,
    onSuccess?: (created: AccountTransaction) => void,
    onError?: (message: string) => void,
  ): void {
    this.http.post<AccountTransaction>(
      `${this.apiUrl}/api/Accounts/${accountId}/adjustments`, dto, idempotent(),
    ).subscribe({
      next: created => {
        this.refresh();
        this.revision.update(v => v + 1);
        onSuccess?.(created);
      },
      error: err => onError?.(messageOf(err)),
    });
  }

  createTransfer(
    dto: CreateAccountTransferDto,
    onSuccess?: (created: AccountTransfer) => void,
    onError?: (message: string) => void,
  ): void {
    this.http.post<AccountTransfer>(`${this.apiUrl}/api/Accounts/transfers`, dto, idempotent())
      .subscribe({
        next: created => {
          this.refresh();
          this.revision.update(v => v + 1);
          onSuccess?.(created);
        },
        error: err => onError?.(messageOf(err)),
      });
  }
}

/**
 * Headers for a money-creating command. A fresh key per attempt is enough: the
 * point is that *this* request can be retried by the transport without posting
 * twice, not that two deliberate clicks collapse into one.
 */
function idempotent(): { headers: HttpHeaders } {
  return { headers: new HttpHeaders({ 'Idempotency-Key': crypto.randomUUID() }) };
}

/** Drops empty values so the query string carries only real filters. */
function toParams(query: TransactionQuery): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    params[key] = String(value);
  }
  return params;
}

/** Русское объяснение отказа — см. `describeHttpError`. */
function messageOf(err: unknown): string {
  return describeHttpError(err, 'Счёт или операция успели измениться — обновите страницу');
}
