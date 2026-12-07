/**
 * Русские формулировки серверных отказов.
 *
 * Бекенд отдаёт `detail` на английском и без стабильного кода ошибки, поэтому
 * сопоставляем по самому тексту. Ключ — ровно та строка, которую возвращает
 * `ErrorResponseFactory`; значение — то, что увидит пользователь.
 *
 * Чего здесь нет — того и не показываем: незнакомый ответ заменяется общей
 * фразой по HTTP-статусу (см. `describeHttpError`), чтобы английский текст
 * никогда не доходил до интерфейса. Сознательно не переведены внутренние
 * инварианты бекенда («No active transaction to commit», «JWT options were not
 * found» и подобные): это 500-е, и пользователю от их текста пользы нет.
 */
export const SERVER_MESSAGES_RU: Readonly<Record<string, string>> = {
  // ─── Счета ───
  'Account not found.': 'Счёт не найден',
  'Account currency cannot be changed after creation. Create a new account instead.':
    'Валюту счёта нельзя изменить после создания — создайте новый счёт',
  'Account currency cannot be changed after creation.':
    'Валюту счёта нельзя изменить после создания',
  'Direct balance changes are not supported. A balance adjustment operation is required.':
    'Остаток меняется только поправкой — воспользуйтесь кнопкой «Поправить остаток»',
  'Manage this account through its savings goal.': 'Этим счётом управляет накопительная цель',
  'The account is in use or no longer has a zero balance. Change default/budget bindings before archiving.':
    'Счёт ещё используется или на нём есть остаток. Обнулите остаток и снимите привязки — основной счёт, бюджет, оплаты',
  'Only an account with a zero balance can be archived.':
    'Архивировать можно только счёт с нулевым остатком',
  'The account has history or is still used as a default, budget or payment source.':
    'По счёту есть история или он используется как основной, бюджетный или источник оплаты',
  'An account with transactions cannot be deleted.':
    'Счёт с операциями удалить нельзя — уберите его в архив',
  'An account used by shopping lists cannot be deleted.':
    'Счёт используется в списках покупок, удалить его нельзя',
  'A savings goal account cannot be deleted.': 'Счёт накопительной цели удалить нельзя',
  'The dedicated finance account cannot be deleted.': 'Служебный счёт финансов удалить нельзя',
  'Only the account owner can modify this personal account.':
    'Личный счёт может менять только его владелец',
  'Only the owner can move funds in this personal account.':
    'Переводить деньги по личному счёту может только его владелец',
  'A personal account must have an owner.': 'У личного счёта должен быть владелец',
  'A shared account must not have an owner.': 'У общего счёта не может быть владельца',
  'Account scope must be \'personal\' or \'shared\'.': 'Счёт бывает личным или общим',
  'scope must be personal or shared.': 'Счёт бывает личным или общим',
  'Both accounts must belong to the same team.': 'Оба счёта должны принадлежать одной команде',
  'The account is missing or archived.': 'Счёт не найден или находится в архиве',
  'Restore the archived account before changing its operations.':
    'Верните счёт из архива, чтобы менять его операции',
  'Restore archived accounts before transferring funds.':
    'Верните счета из архива, чтобы делать перевод',
  'Restore the archived account before selecting it for purchases.':
    'Верните счёт из архива, чтобы оплачивать им покупки',
  'An archived account cannot be the default.': 'Архивный счёт не может быть основным',
  'A savings goal account cannot be the default.': 'Счёт накопительной цели не может быть основным',
  'Only an accessible shared account or your own personal account can be the default.':
    'Основным может быть общий счёт команды или ваш личный',
  'The default account must use RUB with whole kopecks.':
    'Основным может быть только рублёвый счёт с целыми копейками',
  'The default account binding is invalid.': 'Привязка основного счёта повреждена — выберите счёт заново',
  'Invalid account scope.': 'Неизвестный тип счёта',
  'Invalid transaction kind.': 'Неизвестный тип операции',

  // ─── Операции ───
  'Account transaction not found.': 'Операция не найдена',
  'Only the author can modify or select a transaction without an account.':
    'Операцию без счёта может менять только тот, кто её создал',
  'Only the author can modify a transaction without an account.':
    'Операцию без счёта может менять только тот, кто её создал',
  'The transaction has changed. Reload it before editing.':
    'Операция изменилась — обновите страницу и попробуйте снова',
  'The transaction has changed. Reload it before deleting.':
    'Операция изменилась — обновите страницу и попробуйте снова',
  'The transaction has changed or was deleted. Reload it before deleting.':
    'Операция изменилась или уже удалена — обновите страницу',
  'The transaction changed or its source is unavailable. Reload it before editing.':
    'Операция изменилась или её счёт недоступен — обновите страницу',
  'A source account is missing or archived. No changes were saved.':
    'Счёт не найден или в архиве — изменения не сохранены',
  'This operation requires a dedicated modification workflow.':
    'Такую операцию правят через её собственный раздел, а не здесь',
  'This operation requires a dedicated deletion workflow.':
    'Такую операцию удаляют через её собственный раздел, а не здесь',
  'Only ordinary income and expenses can change their payment source.':
    'Менять счёт можно только у обычного дохода или расхода',
  'The new source must be an active account of the same team and currency.':
    'Новый счёт должен быть активным, той же команды и валюты',
  'The source must use the transaction\'s currency. Currency exchange requires a separate workflow.':
    'Счёт должен быть в валюте операции — обмен валют делается отдельно',
  'Currency must match the account currency.': 'Валюта операции должна совпадать с валютой счёта',
  'Currency is required for a transaction without an account.':
    'Для операции без счёта нужно указать валюту',
  'Transfers and adjustments require an account.': 'Перевод и поправка невозможны без счёта',
  'A transfer group is required.': 'Перевод должен состоять из двух связанных операций',
  'Only transfers must have a non-empty transfer group and no category.':
    'Группа перевода есть только у переводов, и категории у них нет',
  'Transfer currencies must match their accounts.': 'Валюты перевода должны совпадать с валютами счетов',
  'Amounts must match for a transfer in the same currency. Record fees separately.':
    'Внутри одной валюты суммы перевода должны совпадать — комиссию проведите отдельно',
  'Source and destination accounts must be different.': 'Счета списания и зачисления должны быть разными',
  'The amount sign must match the transaction kind.': 'Знак суммы не совпадает с типом операции',
  'Amount must be positive.': 'Сумма должна быть больше нуля',
  'Amount must be non-zero.': 'Сумма не может быть нулевой',
  'The amount or its RUB equivalent is too large.': 'Сумма или её рублёвый эквивалент слишком велики',
  'Insufficient funds.': 'Недостаточно средств',
  'The finance account requires whole kopecks.': 'Служебный счёт финансов принимает только целые копейки',
  'The legacy API requires whole kopecks.': 'Этот способ записи принимает только целые копейки',
  'Date and occurredOn must refer to the same calendar date.': 'Даты операции не совпадают между собой',
  'kind must be expense, income, transfer or adjustment.': 'Неизвестный тип операции',
  'version must be positive.': 'Неверная версия операции — обновите страницу',
  'take must be between 1 and 120.': 'Слишком большой запрос истории',
  'page must be positive; pageSize must be between 1 and 200.': 'Неверные параметры страницы',

  // ─── Валюты ───
  'Currency not found.': 'Валюта не найдена',
  'Currency code is required.': 'Нужен код валюты',
  'Currency code length must be 1..10.': 'Код валюты — от 1 до 10 символов',
  'Code is required.': 'Нужно указать код',
  'Code length must be 1..10.': 'Код — от 1 до 10 символов',
  'RUB is missing from the currency dictionary.': 'В справочнике валют нет рубля',

  // ─── Накопительные цели ───
  'Savings goal not found.': 'Цель не найдена',
  'Only the owner can modify this personal savings goal.':
    'Личную цель может менять только её владелец',
  'Only the owner can close this personal savings goal.':
    'Личную цель может закрыть только её владелец',
  'Only the owner can move funds in this personal savings account.':
    'Переводить деньги по личной цели может только её владелец',
  'Withdraw all saved funds before closing the goal.': 'Снимите все накопления, прежде чем закрывать цель',
  'Target cannot be less than current saved amount.': 'Цель не может быть меньше уже накопленной суммы',
  'The savings goal is not linked to an account.': 'К цели не привязан счёт',
  'The savings goal must be migrated first.': 'Цель ещё не переведена на счета',
  'The savings goal changed. Reload the page and try again.':
    'Цель изменилась — обновите страницу и попробуйте снова',
  'The savings goal was closed or changed. Reload the page.':
    'Цель закрыта или изменилась — обновите страницу',
  'The savings account is missing.': 'Счёт цели не найден',
  'The savings account is missing. Reload the page.': 'Счёт цели не найден — обновите страницу',
  'The savings account changed or is still in use. Reload the page and try again.':
    'Счёт цели изменился или ещё используется — обновите страницу',
  'The savings account is still in use and cannot be closed.': 'Счёт цели ещё используется и не может быть закрыт',
  'The savings account cannot be replaced.': 'Счёт цели нельзя заменить',
  'The savings source and destination must be different accounts.':
    'Счета списания и зачисления должны быть разными',
  'The account is missing or the savings goal has insufficient funds.':
    'Счёт не найден или на цели недостаточно средств',
  'Savings movements require two active RUB accounts of this team.':
    'Для движения по цели нужны два активных рублёвых счёта команды',
  'A savings goal requires an active RUB account owned by its creator or shared with its team.':
    'Цели нужен активный рублёвый счёт — личный её автора или общий',
  'Account-backed savings must be changed through transfers.':
    'Накопления на счёте меняются только переводами',
  'The account balance must match the saved amount before linking.':
    'Перед привязкой остаток счёта должен совпасть с накопленной суммой',
  'Use the savings goal endpoints to move these funds.': 'Эти деньги переводят через накопительную цель',
  'Savings account not found.': 'Счёт цели не найден',
  'The savings account must be loaded.': 'Счёт цели не загружен — обновите страницу',
  'Invalid savings account state.': 'Состояние счёта цели повреждено — обновите страницу',
  'A savings goal account cannot be used for shopping payments.':
    'Счётом накопительной цели нельзя оплачивать покупки',

  // ─── Списки покупок и планы ───
  'Shopping list not found.': 'Список покупок не найден',
  'Shopping list item not found.': 'Товар не найден',
  'The item does not belong to this shopping list.': 'Товар не из этого списка',
  'Item IDs do not match the items in the list.': 'Состав списка изменился — обновите страницу',
  'Shopping list prices use RUB. Select a RUB account.':
    'Цены в списке указаны в рублях — выберите рублёвый счёт',
  'Shopping lists require an active RUB account of their team.':
    'Списку покупок нужен активный рублёвый счёт команды',
  'Only the account owner can select this personal account for purchases.':
    'Личный счёт для покупок может выбрать только его владелец',
  'The linked payment is missing; reload the shopping list.':
    'Оплата не найдена — обновите список покупок',
  'The linked payment no longer matches the shopping list.':
    'Оплата больше не совпадает со списком — обновите страницу',
  'Planned purchase not found.': 'Запланированная покупка не найдена',
  'Recurring payment not found.': 'Регулярный платёж не найден',
  'Monthly limit cannot be negative.': 'Месячный лимит не может быть отрицательным',
  'Weekly limit cannot be negative.': 'Недельный лимит не может быть отрицательным',
  'The finance account must be a shared RUB account of this team.':
    'Счётом финансов может быть только общий рублёвый счёт команды',
  'The team\'s finance account cannot be replaced.': 'Счёт финансов команды нельзя заменить',
  'Finance account binding not found.': 'Счёт финансов не привязан',
  'Invalid finance account binding.': 'Привязка счёта финансов повреждена',
  'Existing finance data must be migrated first.': 'Сначала нужно перенести старые данные финансов',
  'The team has no member to create its finance account.': 'В команде некому создать счёт финансов',

  // ─── Задачи ───
  'Task not found.': 'Задача не найдена',
  'Backlog task not found.': 'Задача не найдена в бэклоге',
  'Column not found.': 'Колонка не найдена',
  'Target column not found.': 'Колонка назначения не найдена',
  'The column belongs to another team.': 'Колонка принадлежит другой команде',
  'The task column is unavailable.': 'Колонка недоступна',
  'The default task column is unavailable.': 'Колонка по умолчанию недоступна',
  'The task is already on the board.': 'Задача уже на доске',
  'Only an active, unfinished task can be added to the board.':
    'На доску попадают только активные незавершённые задачи',
  'An archived task cannot be changed.': 'Архивную задачу изменить нельзя',
  'An archived task cannot be edited.': 'Архивную задачу изменить нельзя',
  'Time entries of an archived task cannot be changed.': 'Время архивной задачи изменить нельзя',
  'Time entry not found.': 'Запись времени не найдена',
  'Time spent must be a positive number of minutes.': 'Время указывается в минутах и больше нуля',
  'The target position is no longer available. Reload the board.':
    'Это место на доске уже занято — обновите страницу',
  'Specify a non-negative position or one neighbouring card.':
    'Укажите позицию или одну соседнюю карточку',
  'The linked backlog task is unavailable.': 'Связанная задача бэклога недоступна',
  'Recurring task not found.': 'Повторяющаяся задача не найдена',
  'The card is no longer available.': 'Карточки больше нет — обновите страницу',
  'The week task snapshot is invalid.': 'Снимок недели повреждён — обновите страницу',
  'Routine work cannot be repeated because its current week is missing.':
    'Рутину нечем повторить — текущая неделя не найдена',
  'Only an active routine task on the closing week can be repeated.':
    'Повторяется только активная рутинная задача закрываемой недели',
  'The closing week must have an identifier.': 'У закрываемой недели нет идентификатора',
  'The new week must start after the current week ends.':
    'Новая неделя должна начинаться после окончания текущей',
  'A week must run from Monday through Sunday, using dates without a time component.':
    'Неделя идёт с понедельника по воскресенье, без времени в датах',
  'EndDate must be after StartDate.': 'Дата окончания должна быть позже даты начала',
  'Invalid priority.': 'Неизвестный приоритет',
  'Assignee is not a team member.': 'Исполнитель не состоит в команде',
  'All assignees must belong to your team.': 'Все исполнители должны быть в вашей команде',
  'AssigneeUserId is required when AssigneeKind = User.': 'Выберите исполнителя',
  'Unknown AssigneeKind.': 'Неизвестный тип исполнителя',

  // ─── Категории ───
  'Category not found.': 'Категория не найдена',

  // ─── Доступ и учётная запись ───
  'Access denied.': 'Нет доступа',
  'Invalid credentials': 'Неверный логин или пароль',
  'Invalid or expired refresh token': 'Сессия истекла — войдите заново',
  'User not found': 'Пользователь не найден',
  'User already belongs to a team.': 'Пользователь уже состоит в команде',
  'Team not found.': 'Команда не найдена',
  'The user\'s team has changed. Reload the page.': 'Команда изменилась — обновите страницу',
  'Target user already belongs to a team.': 'Этот пользователь уже состоит в команде',
  'Avatar bytes are required.': 'Файл аватара пуст',
  'Avatar file is empty.': 'Файл аватара пуст',
  'Unsupported content type. Allowed: image/jpeg, image/png, image/webp.':
    'Поддерживаются только JPEG, PNG и WebP',
  'Unsupported image format. Allowed: JPEG, PNG, WebP.': 'Поддерживаются только JPEG, PNG и WebP',
  'Unsupported image format.': 'Формат изображения не поддерживается',

  // ─── Общие ───
  'Title is required.': 'Введите название',
  'Title is too long (max 200).': 'Название длиннее 200 символов',
  'Title is too long (max 500).': 'Название длиннее 500 символов',
  'Name is required.': 'Введите название',
  'Name is too long (max 100).': 'Название длиннее 100 символов',
  'Name must not exceed 200 characters.': 'Название длиннее 200 символов',
  'Idempotency-Key must contain 1 to 128 printable ASCII characters without spaces.':
    'Повторите попытку: запрос ушёл с некорректным ключом',
  'This Idempotency-Key was already used with a different request.':
    'Этот запрос уже выполнялся с другими данными — обновите страницу',
  'The command failed; its idempotency reservation is rolled back.':
    'Не удалось выполнить операцию — попробуйте ещё раз',
  'Validation failed': 'Сервер отклонил данные',
  'An error occurred.': 'Ошибка на сервере — попробуйте позже',
  'An unexpected error occurred.': 'Ошибка на сервере — попробуйте позже',
  'Not found': 'Не найдено',
  'Conflict': 'Данные успели измениться — обновите страницу',
  'Unauthorized': 'Сессия истекла — войдите заново',
  'Forbidden': 'Нет доступа',
};

/** Русский текст серверного отказа, если он нам знаком. */
export function translateServerMessage(detail: unknown): string | null {
  if (typeof detail !== 'string') return null;
  return SERVER_MESSAGES_RU[detail.trim()] ?? null;
}
