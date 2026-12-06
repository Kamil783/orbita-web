import { Injectable, computed, signal, inject, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import * as signalR from '@microsoft/signalr';
import { environment } from '../../../../environments/environment';
import { AppNotification, NotificationType } from '../models/notification.models';

/**
 * API endpoints:
 *
 * GET    /api/Notifications                → AppNotification[]  Load all notifications for the current user
 * POST   /api/Notifications/test           → AppNotification    Send a test notification to the current user
 * PATCH  /api/Notifications/:id/read       → void               Mark a single notification as read
 * POST   /api/Notifications/read-all       → void               Mark all notifications as read
 * DELETE /api/Notifications/:id            → void               Delete a single notification
 * DELETE /api/Notifications                → void               Delete all notifications
 *
 * SignalR hub: /hubs/notifications
 *   Server → Client: ReceiveNotification(AppNotification)
 */

@Injectable({ providedIn: 'root' })
export class NotificationService implements OnDestroy {
  private readonly apiUrl = environment.apiUrl;
  private readonly http = inject(HttpClient);

  private hubConnection: signalR.HubConnection | null = null;
  private tokenFactory: (() => string | null) | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionVersion = 0;
  private loadRequestId = 0;

  private readonly _notifications = signal<AppNotification[]>([]);
  private readonly _toasts = signal<AppNotification[]>([]);

  readonly notifications = this._notifications.asReadonly();
  readonly toasts = this._toasts.asReadonly();

  readonly unreadCount = computed(() =>
    this._notifications().filter(n => !n.read).length,
  );

  /** Load initial notifications from API */
  loadNotifications(): void {
    const session = this.sessionVersion;
    const request = ++this.loadRequestId;
    const knownIds = new Set(this._notifications().map(n => n.id));
    this.http.get<AppNotification[]>(`${this.apiUrl}/api/Notifications`).subscribe({
      next: list => {
        if (session !== this.sessionVersion || request !== this.loadRequestId) return;
        // Сохраняем сообщения, пришедшие по SignalR, пока выполнялся HTTP-запрос.
        const arrivals = this._notifications().filter(n => !knownIds.has(n.id));
        const merged = new Map([...list, ...arrivals].map(n => [n.id, n]));
        this._notifications.set([...merged.values()].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ));
      },
      error: err => console.warn('Failed to load notifications:', err.message),
    });
  }

  /** Start SignalR connection */
  startConnection(tokenFactory: () => string | null): void {
    if (this.hubConnection) return;

    this.tokenFactory = tokenFactory;

    this.hubConnection = new signalR.HubConnectionBuilder()
      .withUrl(`${this.apiUrl}/hubs/notifications`, {
        accessTokenFactory: () => this.tokenFactory?.() ?? '',
      })
      .withAutomaticReconnect()
      .build();

    const currentConnection = this.hubConnection;
    currentConnection.on('ReceiveNotification', (notification: AppNotification) => {
      if (this.hubConnection === currentConnection) this.handleIncoming(notification);
    });

    const connection = this.hubConnection;
    connection.onreconnected(() => {
      if (this.hubConnection === connection) this.loadNotifications();
    });
    connection.onclose(() => this.scheduleReconnect(connection));
    void this.connect(connection);
  }

  private async connect(connection: signalR.HubConnection): Promise<void> {
    if (this.hubConnection !== connection || connection.state !== signalR.HubConnectionState.Disconnected) return;
    try {
      await connection.start();
      if (this.hubConnection === connection) this.loadNotifications();
    } catch (err) {
      if (this.hubConnection !== connection) return;
      console.warn('SignalR connection failed; retrying:', err);
      this.scheduleReconnect(connection);
    }
  }

  private scheduleReconnect(connection: signalR.HubConnection): void {
    if (this.hubConnection !== connection || this.reconnectTimer !== null) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect(connection);
    }, 5000);
  }

  /** Stop SignalR connection */
  stopConnection(): void {
    const connection = this.hubConnection;
    this.hubConnection = null;
    this.tokenFactory = null;
    this.sessionVersion++;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this._notifications.set([]);
    this._toasts.set([]);
    void connection?.stop().catch(err => console.warn('SignalR stop failed:', err));
  }

  /** Push a notification (used by SignalR callback) */
  handleIncoming(notification: AppNotification): void {
    const known = this._notifications().some(n => n.id === notification.id);
    this._notifications.update(list => [notification, ...list.filter(n => n.id !== notification.id)]);
    if (known) return;

    this._toasts.update(list => [...list, notification]);

    setTimeout(() => {
      this.dismissToast(notification.id);
    }, 5000);
  }

  dismissToast(id: string): void {
    this._toasts.update(list => list.filter(n => n.id !== id));
  }

  markAsRead(id: string): void {
    this._notifications.update(list =>
      list.map(n => (n.id === id ? { ...n, read: true } : n)),
    );
    this.http.patch(`${this.apiUrl}/api/Notifications/${id}/read`, {}).subscribe();
  }

  markAllAsRead(): void {
    this._notifications.update(list => list.map(n => ({ ...n, read: true })));
    this.http.post(`${this.apiUrl}/api/Notifications/read-all`, {}).subscribe();
  }

  /** Remove a single notification (locally + on the server). */
  remove(id: string): void {
    this._notifications.update(list => list.filter(n => n.id !== id));
    this._toasts.update(list => list.filter(n => n.id !== id));
    this.http.delete(`${this.apiUrl}/api/Notifications/${id}`).subscribe();
  }

  /** Remove all notifications (locally + on the server). */
  removeAll(): void {
    this._notifications.set([]);
    this.http.delete(`${this.apiUrl}/api/Notifications`).subscribe();
  }

  /**
   * Show a notification purely client-side (без обращения к API).
   * Появится тот же тост, что и от SignalR-уведомления, и добавится в список.
   *
   * Пример:
   *   notificationService.notify({
   *     type: 'task',
   *     title: 'Задача сохранена',
   *     message: 'Изменения применены',
   *   });
   */
  notify(input: {
    type: NotificationType;
    title: string;
    message: string;
    /** Если не задано — тост пропадёт сам через 5 сек. Передай 0 чтобы не скрывать автоматически. */
    durationMs?: number;
    /** Показать всплывающий toast. По умолчанию true. */
    toast?: boolean;
    /** Добавить в дропдаун колокольчика. По умолчанию true. */
    dropdown?: boolean;
  }): AppNotification {
    const notification: AppNotification = {
      id: this.generateId(),
      type: input.type,
      title: input.title,
      message: input.message,
      read: false,
      createdAt: new Date(),
    };

    if (input.dropdown !== false) {
      this._notifications.update(list => [notification, ...list]);
    }

    if (input.toast !== false) {
      this._toasts.update(list => [...list, notification]);
      const duration = input.durationMs ?? 5000;
      if (duration > 0) {
        setTimeout(() => this.dismissToast(notification.id), duration);
      }
    }

    return notification;
  }

  /**
   * Показать только всплывающий toast без добавления в дропдаун.
   * Удобно для быстрых системных сообщений («Сохранено», «Ошибка сети» и т.п.).
   */
  showToast(input: {
    type: NotificationType;
    title: string;
    message: string;
    durationMs?: number;
  }): AppNotification {
    return this.notify({ ...input, dropdown: false });
  }

  /**
   * Сообщить о неудаче. Всегда тип `alert`, из какого бы раздела ни пришёл
   * отказ: ошибка выглядит одинаково и не маскируется под обычное событие
   * финансов или задач.
   */
  showError(title: string, message = ''): AppNotification {
    return this.showToast({ type: 'alert', title, message });
  }

  private generateId(): string {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
    return `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /** Send a test notification via the API */
  sendTestNotification(): void {
    this.http.post<AppNotification>(`${this.apiUrl}/api/Notifications/test`, {}).subscribe(notification => {
      this.handleIncoming(notification);
    });
  }

  ngOnDestroy(): void {
    this.stopConnection();
  }
}
