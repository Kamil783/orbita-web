// ─── Domain models ───

/**
 * Transaction "wallet" — which budget the operation belongs to.
 *
 * - `personal` — личные деньги пользователя (никак не влияют на общий баланс).
 * - `shared`   — общий баланс (пара/семья); списывается с `/api/Finance/balance`.
 * - `team`     — командный бюджет (рабочая команда, общий проект и т.п.).
 *
 * For backwards compatibility creation/update DTOs still send `fromBalance`
 * (`true` ⇔ `shared`, `false` ⇔ `personal`) — the server may map it to
 * `transactionType` on the way in. Responses always include `transactionType`.
 */
export type TransactionType = 'personal' | 'shared' | 'team';

export interface Transaction {
  id: string;
  categoryId: string;
  /**
   * Who recorded the operation. Optional because older payloads of
   * `/api/Finance/transactions` did not include it; the author filter checks
   * for its presence before offering itself.
   */
  creatorId?: string;
  title: string;
  date: string;
  amount: number;             // kopecks, negative = expense, positive = income
  timestamp: number;          // ms since epoch
  /** Wallet/source of the transaction (new field — preferred). */
  transactionType: TransactionType;
  /**
   * Legacy boolean kept for backwards compatibility on older responses.
   * `true` = shared, `false` = personal. Prefer `transactionType` when available.
   */
  fromBalance?: boolean;
}

export interface SavingsGoal {
  id: string;
  name: string;
  target: number;       // kopecks
  current: number;      // kopecks
}

export interface SpendingLimits {
  monthlyLimit: number; // kopecks, 0 = not set
  weeklyLimit: number;  // kopecks, 0 = not set
}

export interface ChartDataPoint {
  label: string;
  value: number;        // rubles
}

// ─── Recurring (mandatory) payments ───

export interface RecurringPayment {
  id: string;
  title: string;
  amount: number;        // kopecks, positive (expense amount)
  dayOfMonth: number;    // 1..31, due day each month
  categoryId?: string;   // optional link to category
}

export interface CreateRecurringPaymentDto {
  title: string;
  amount: number;        // kopecks, positive
  dayOfMonth: number;    // 1..31
  categoryId?: string;
}

export interface UpdateRecurringPaymentDto {
  title?: string;
  amount?: number;       // kopecks, positive
  dayOfMonth?: number;   // 1..31
  categoryId?: string | null;
}

// ─── Shopping list ───

export type ShoppingListType = 'personal' | 'shared' | 'team';

export interface ShoppingListItem {
  id: string;
  name: string;
  price: number | null;  // kopecks, null = unknown
  bought: boolean;
  order: number;         // position within the list (asc)
}

export interface ShoppingList {
  id: string;
  name: string;
  items: ShoppingListItem[];
  createdAt: number;     // ms since epoch
  listType: ShoppingListType;
  pinned: boolean;       // pinned lists are always shown on top
}

// ─── Planned purchases (monthly purchase plan) ───

export type PlannedPurchaseStatus = 'planned' | 'bought' | 'cancelled';

/**
 * Direction of the cashflow:
 *   'expense' — outgoing (a purchase). Default when omitted on create.
 *   'income'  — incoming (planned earnings, refund, etc.)
 */
export type PlannedPurchaseDirection = 'expense' | 'income';

/**
 * Who is responsible for a planned purchase.
 *   'user' — a specific team member (`assigneeUserId` is required)
 *   'team' — the whole team buys it together (no specific user)
 *   null   — unassigned (no specific user)
 */
export type PlannedPurchaseAssigneeKind = 'user' | 'team' | null;

export interface PlannedPurchase {
  id: string;
  title: string;
  date: string;                            // ISO 'YYYY-MM-DD' — planned date
  direction: PlannedPurchaseDirection;     // 'expense' or 'income'
  amount: number;                          // kopecks, planned amount (positive)
  /**
   * Actual amount once the operation is realised, in kopecks.
   * Set on PATCH together with `status: 'bought'`. `null` = not realised yet
   * or rolled back to planned.
   */
  actualAmount: number | null;
  assigneeKind: PlannedPurchaseAssigneeKind;
  assigneeUserId: string | null;           // only when assigneeKind === 'user'
  categoryId: string | null;
  note: string;                            // optional details, '' if not set
  status: PlannedPurchaseStatus;
  createdAt: number;                       // ms since epoch
}

/**
 * Server constraints:
 *   - `assigneeKind: 'team' | null` → `assigneeUserId` MUST be `null`.
 *   - `assigneeKind: 'user'`        → `assigneeUserId` is REQUIRED.
 */
export interface CreatePlannedPurchaseDto {
  title: string;
  date: string;                            // ISO 'YYYY-MM-DD'
  /** `null` → server defaults to 'expense'. */
  direction: PlannedPurchaseDirection | null;
  amount: number;                          // kopecks, positive
  /** Optional — when set on create, the entry is immediately realised. */
  actualAmount: number | null;
  assigneeKind: PlannedPurchaseAssigneeKind;
  assigneeUserId: string | null;
  categoryId: string | null;
  note: string | null;
}

/**
 * All fields optional. Server-side semantics:
 *   - `direction` omitted/undefined → not touched.
 *   - `actualAmount: null`         → clear the actual amount (mark not-yet-realised).
 *   - `actualAmount: number`       → set actual amount (typically together with `status: 'bought'`).
 */
export interface UpdatePlannedPurchaseDto {
  title?: string;
  date?: string;                           // ISO 'YYYY-MM-DD'
  direction?: PlannedPurchaseDirection | null;
  amount?: number;                         // kopecks, positive
  actualAmount?: number | null;
  assigneeKind?: PlannedPurchaseAssigneeKind;
  assigneeUserId?: string | null;
  categoryId?: string | null;
  note?: string | null;
  status?: PlannedPurchaseStatus;
}

// ─── Request DTOs ───

export interface CreateTransactionDto {
  categoryId: string;
  title: string;
  amount: number;       // kopecks, signed
  fromBalance: boolean; // true = deduct from balance, false = external source
  date?: string;        // ISO date 'YYYY-MM-DD', defaults to today on backend
}

export interface UpdateTransactionDto {
  categoryId?: string | null;
  title?: string;
  amount?: number;      // kopecks, signed
  fromBalance?: boolean;
  date?: string;        // ISO date 'YYYY-MM-DD'
}

export interface CreateSavingsGoalDto {
  name: string;
  target: number;       // kopecks
}

export interface FundSavingsGoalDto {
  amount: number;       // kopecks, positive delta
}

export interface UpdateSavingsGoalDto {
  name?: string;
  target?: number;       // kopecks
}

export interface WithdrawSavingsGoalDto {
  amount: number;       // kopecks, positive value to withdraw
}

export interface CreateShoppingListDto {
  name: string;
  /**
   * Wallet source for the list, analogous to a transaction.
   *   `false` → personal список,
   *   `true`  → shared (общий) список.
   * Team-type lists are created via a separate workspace flow, not from this DTO.
   * The server is responsible for mapping `fromBalance` → `listType`.
   */
  fromBalance: boolean;
}

export interface CreateShoppingListItemDto {
  name: string;
  price: number | null;   // kopecks, null = unknown
}

export interface UpdateShoppingListItemDto {
  name?: string;
  price?: number | null;  // kopecks, null = unknown
}

export interface UpdateShoppingListDto {
  name?: string;
  pinned?: boolean;
  listType?: ShoppingListType;
}

export interface ReorderShoppingListItemsDto {
  itemIds: string[]; // new order, top → bottom
}

export interface ToggleShoppingListItemDto {
  bought: boolean;
}

export interface AdjustBalanceDto {
  amount: number;       // kopecks, signed delta
}

// ─── Response models ───

export interface BalanceResponse {
  balance: number;      // kopecks
}

export interface PreviousMonthBalanceResponse {
  balance: number;      // kopecks
}
