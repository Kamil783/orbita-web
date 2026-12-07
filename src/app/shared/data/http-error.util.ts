import { HttpErrorResponse } from '@angular/common/http';
import { translateServerMessage } from './server-message.ru';

/**
 * Одна строка о неудавшемся запросе — на русском и по делу.
 *
 * Сервер объясняет отказ точнее, чем HTTP-статус, но пишет по-английски и без
 * кода ошибки, поэтому сначала ищем его текст в словаре. Незнакомый ответ
 * заменяем фразой по статусу: лучше общее русское объяснение, чем английское
 * точное.
 */
export function describeHttpError(error: unknown, conflict = 'Данные успели измениться — обновите страницу'): string {
  const translated = translateServerMessage(detailOf(error));
  if (translated) return translated;

  const status = error instanceof HttpErrorResponse ? error.status : -1;

  switch (status) {
    case 0: return 'Нет связи с сервером';
    case 400: return 'Сервер отклонил данные';
    case 401: return 'Сессия истекла — войдите заново';
    case 403: return 'Нет доступа';
    case 404: return 'Не найдено — обновите страницу';
    case 409: return conflict;
    default: return 'Ошибка на сервере — попробуйте позже';
  }
}

/**
 * Текст отказа так, как его прислал сервер: `detail` из problem details, а для
 * ошибки валидации — первое сообщение по полю.
 */
function detailOf(error: unknown): string | null {
  const body = (error as { error?: ProblemDetails })?.error;
  if (!body || typeof body !== 'object') return null;

  // При ошибке валидации `detail` — это общее «Validation failed», а разбор по
  // полям лежит в `errors`, поэтому он важнее.
  const firstFieldError = Object.values(body.errors ?? {}).flat().find(m => typeof m === 'string');
  return firstFieldError ?? body.detail ?? body.title ?? body.message ?? null;
}

interface ProblemDetails {
  detail?: string;
  title?: string;
  message?: string;
  errors?: Record<string, string[]>;
}
