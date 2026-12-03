import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  OnDestroy,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthFunctionsService } from '@modules/auth';
import { ToastService } from '../../core/services/toast/toast.service';
import {
  ProgressCategory,
  ProgressPhoto,
  ProgressPhotosService,
} from '../services/progress-photos.service';

@Component({
  selector: 'app-progress-photos',
  imports: [ReactiveFormsModule],
  templateUrl: './progress-photos.component.html',
  styleUrl: './progress-photos.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closeViewer()' },
})
export class ProgressPhotosComponent implements OnDestroy {
  protected readonly service = inject(ProgressPhotosService);
  private readonly authFunctions = inject(AuthFunctionsService);
  private readonly toast = inject(ToastService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private viewerTrigger: HTMLElement | null = null;

  protected readonly busy = signal(false);
  protected readonly collapsed = signal<ReadonlySet<string>>(new Set());
  protected readonly urls = signal<Record<string, string>>({});
  protected readonly viewer = signal<{ url: string; alt: string } | null>(null);

  protected readonly passphraseControl = new FormControl('', [
    Validators.required,
    Validators.minLength(8),
  ]);
  protected readonly newCategoryControl = new FormControl('', [Validators.required]);
  protected readonly dateControl = new FormControl(new Date().toISOString().slice(0, 10), [
    Validators.required,
  ]);

  protected async unlock(): Promise<void> {
    const uid = this.authFunctions.currentUserProfile()?.uid;
    if (!uid || this.passphraseControl.invalid || this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await this.service.unlock(uid, this.passphraseControl.value ?? '');
      this.passphraseControl.reset('');
      await this.loadUrls();
    } catch (error) {
      this.service.lock();
      this.toast.open(error instanceof Error ? error.message : 'Kunne ikke låse op', 'error');
    } finally {
      this.busy.set(false);
    }
  }

  protected openViewer(url: string, alt: string, event: Event): void {
    this.viewerTrigger = event.currentTarget as HTMLElement;
    this.viewer.set({ url, alt });
    queueMicrotask(() =>
      this.host.nativeElement.querySelector<HTMLElement>('.viewer-close')?.focus(),
    );
  }

  protected closeViewer(): void {
    if (!this.viewer()) {
      return;
    }
    this.viewer.set(null);
    this.viewerTrigger?.focus();
    this.viewerTrigger = null;
  }

  protected lock(): void {
    this.closeViewer();
    this.revokeUrls();
    this.service.lock();
  }

  protected photosFor(category: ProgressCategory): ProgressPhoto[] {
    return (this.service.manifest()?.photos ?? [])
      .filter((photo) => photo.categoryId === category.id)
      .sort((a, b) => b.takenAt.localeCompare(a.takenAt));
  }

  protected groupsFor(category: ProgressCategory): { date: string; photos: ProgressPhoto[] }[] {
    const groups = new Map<string, ProgressPhoto[]>();
    for (const photo of this.photosFor(category)) {
      groups.set(photo.takenAt, [...(groups.get(photo.takenAt) ?? []), photo]);
    }
    return Array.from(groups, ([date, photos]) => ({ date, photos }));
  }

  protected formatDate(date: string): string {
    const [year, month, day] = date.split('-');
    return year && month && day ? `${day}-${month}-${year}` : date;
  }

  protected isCollapsed(key: string): boolean {
    return this.collapsed().has(key);
  }

  protected toggle(key: string): void {
    this.collapsed.update((current) => {
      const next = new Set(current);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });
  }

  protected async addCategory(): Promise<void> {
    const name = this.newCategoryControl.value?.trim();
    if (!name) {
      return;
    }
    await this.run(async () => {
      await this.service.addCategory(name);
      this.newCategoryControl.reset('');
    });
  }

  protected async renameCategory(category: ProgressCategory): Promise<void> {
    const name = window.prompt('Nyt navn til kategori', category.name)?.trim();
    if (name) {
      await this.run(() => this.service.renameCategory(category.id, name));
    }
  }

  protected async deleteCategory(category: ProgressCategory): Promise<void> {
    if (!window.confirm(`Slet "${category.name}" og alle billeder i den?`)) {
      return;
    }
    await this.run(() => this.service.deleteCategory(category.id));
  }

  protected async onFileSelected(category: ProgressCategory, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    const takenAt = this.dateControl.value;
    if (!files.length || !takenAt) {
      return;
    }
    await this.run(async () => {
      for (const file of files) {
        await this.service.addPhoto(category.id, file, takenAt);
      }
      await this.loadUrls();
    });
  }

  protected async deletePhoto(photo: ProgressPhoto): Promise<void> {
    if (!window.confirm('Slet dette billede?')) {
      return;
    }
    await this.run(async () => {
      await this.service.deletePhoto(photo.id);
      const url = this.urls()[photo.id];
      if (url) {
        URL.revokeObjectURL(url);
      }
      this.urls.update(({ [photo.id]: _removed, ...rest }) => rest);
    });
  }

  ngOnDestroy(): void {
    this.revokeUrls();
    this.service.lock();
  }

  private async loadUrls(): Promise<void> {
    const photos = this.service.manifest()?.photos ?? [];
    const loaded = { ...this.urls() };
    await Promise.all(
      photos
        .filter((photo) => !loaded[photo.id])
        .map(async (photo) => {
          try {
            loaded[photo.id] = await this.service.loadPhotoUrl(photo);
          } catch {
            // The photo is shown as unavailable.
          }
        }),
    );
    this.urls.set(loaded);
  }

  private revokeUrls(): void {
    Object.values(this.urls()).forEach((url) => URL.revokeObjectURL(url));
    this.urls.set({});
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Handlingen mislykkedes', 'error');
    } finally {
      this.busy.set(false);
    }
  }
}



