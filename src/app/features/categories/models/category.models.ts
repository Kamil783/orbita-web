/**
 * Spending categories — a dictionary shared by every kind of transaction
 * (finance ledger, account operations, planned purchases), which is why it
 * lives in its own feature rather than inside `finance`.
 */
export interface Category {
  id: string;
  name: string;
  icon: string;
  bg: string;
  color: string;
  weeklyLimit?: number;  // kopecks, 0 or undefined = not set
  monthlyLimit?: number; // kopecks, 0 or undefined = not set
}

// ─── Request DTOs ───

export interface CreateCategoryDto {
  name: string;
  icon: string;
  bg: string;
  color: string;
  weeklyLimit?: number;
  monthlyLimit?: number;
}

export interface UpdateCategoryDto {
  name?: string;
  icon?: string;
  bg?: string;
  color?: string;
  weeklyLimit?: number;
  monthlyLimit?: number;
}

// ─── UI constants ───

export const ICON_OPTIONS: { icon: string; label: string }[] = [
  { icon: 'restaurant', label: 'Еда' },
  { icon: 'shopping_bag', label: 'Покупки' },
  { icon: 'directions_car', label: 'Транспорт' },
  { icon: 'home', label: 'Жильё' },
  { icon: 'local_hospital', label: 'Здоровье' },
  { icon: 'school', label: 'Образование' },
  { icon: 'sports_esports', label: 'Развлечения' },
  { icon: 'checkroom', label: 'Одежда' },
  { icon: 'pets', label: 'Питомцы' },
  { icon: 'flight', label: 'Путешествия' },
  { icon: 'payments', label: 'Зарплата' },
  { icon: 'savings', label: 'Накопления' },
  { icon: 'subscriptions', label: 'Подписки' },
  { icon: 'fitness_center', label: 'Спорт' },
  { icon: 'coffee', label: 'Кофе' },
  { icon: 'redeem', label: 'Подарки' },
];

export const COLOR_OPTIONS: { bg: string; color: string }[] = [
  { bg: '#fff7ed', color: '#ea580c' },
  { bg: '#eff6ff', color: '#2563eb' },
  { bg: '#f0fdf4', color: '#16a34a' },
  { bg: '#faf5ff', color: '#9333ea' },
  { bg: '#fefce8', color: '#a16207' },
  { bg: '#fef2f2', color: '#dc2626' },
  { bg: '#f0f9ff', color: '#0891b2' },
  { bg: '#fdf2f8', color: '#db2777' },
];
