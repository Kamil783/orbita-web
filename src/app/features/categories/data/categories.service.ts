import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';
import { Category, CreateCategoryDto, UpdateCategoryDto } from '../models/category.models';

/**
 * API endpoints (still served under the Finance controller — the grouping is
 * the server's, the ownership on the client is ours):
 *
 * GET    /api/Finance/categories       → Category[]
 * POST   /api/Finance/categories       → Category    Body: CreateCategoryDto
 * PATCH  /api/Finance/categories/:id   → Category    Body: UpdateCategoryDto
 */
@Injectable({ providedIn: 'root' })
export class CategoriesService {
  private readonly apiUrl = environment.apiUrl;
  private readonly http = inject(HttpClient);

  readonly categories = signal<Category[]>([]);

  /** Look up by id: `byId().get(categoryId)`. */
  readonly byId = computed(() => {
    const map = new Map<string, Category>();
    for (const c of this.categories()) map.set(c.id, c);
    return map;
  });

  load(): void {
    this.http.get<Category[]>(`${this.apiUrl}/api/Finance/categories`)
      .subscribe(cats => this.categories.set(cats));
  }

  /** Loads once per session; safe to call from every page that needs the dictionary. */
  loadOnce(): void {
    if (this.categories().length === 0) this.load();
  }

  create(dto: CreateCategoryDto): void {
    const tempId = `temp-${Date.now()}`;
    this.categories.update(list => [...list, { id: tempId, ...dto }]);

    this.http.post<Category>(`${this.apiUrl}/api/Finance/categories`, dto)
      .subscribe({
        next: created => {
          this.categories.update(list => list.map(c => c.id === tempId ? created : c));
        },
        error: () => {
          this.categories.update(list => list.filter(c => c.id !== tempId));
        },
      });
  }

  update(id: string, dto: UpdateCategoryDto): void {
    const backup = this.categories();
    this.categories.update(list => list.map(c => c.id === id ? { ...c, ...dto } : c));

    this.http.patch<Category>(`${this.apiUrl}/api/Finance/categories/${id}`, dto)
      .subscribe({
        next: updated => {
          this.categories.update(list => list.map(c => c.id === id ? updated : c));
        },
        error: () => this.categories.set(backup),
      });
  }
}
