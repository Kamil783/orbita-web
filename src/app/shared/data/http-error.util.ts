import { HttpErrorResponse } from '@angular/common/http';

/**
 * One line about a failed request that the user can act on.
 *
 * The server sends a `detail` of its own, but it is English and written for
 * whoever reads the logs, so the status is what we translate. A 409 means
 * something different in every flow — pass the sentence that fits yours.
 */
export function describeHttpError(error: unknown, conflict = 'Данные успели измениться — обновите страницу'): string {
  const status = error instanceof HttpErrorResponse ? error.status : -1;

  switch (status) {
    case 0: return 'Нет связи с сервером';
    case 400: return 'Сервер отклонил данные';
    case 401: return 'Сессия истекла — войдите заново';
    case 403: return 'Нет доступа';
    case 404: return 'Задача или колонка не найдена';
    case 409: return conflict;
    default: return 'Ошибка на сервере — попробуйте позже';
  }
}
