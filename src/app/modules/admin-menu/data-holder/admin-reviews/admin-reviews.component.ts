import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { UserProfile } from '@models/auth/interfaces';
import { DocumentFile } from '@models/storage';
import { StorageFunctions } from '../../../recipes/services/storage-functions.service';

type ReviewTab = 'list' | 'create';

@Component({
  selector: 'app-admin-reviews',
  imports: [ReactiveFormsModule],
  templateUrl: './admin-reviews.component.html',
  styleUrl: './admin-reviews.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminReviewsComponent implements OnInit {
  private readonly storage = inject(StorageFunctions);
  private readonly listTab = viewChild.required<ElementRef<HTMLButtonElement>>('listTab');
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  readonly profiles = input<UserProfile[]>([]);
  readonly sortedProfiles = computed(() => [...this.profiles()].sort((a, b) =>
    `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, 'da'),
  ));
  readonly tab = signal<ReviewTab>('list');
  readonly reviews = signal<DocumentFile[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly saving = signal(false);
  readonly deletingId = signal<string | null>(null);
  readonly confirmingId = signal<string | null>(null);
  readonly message = signal('');
  readonly error = signal('');

  readonly form = new FormGroup({
    uid: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    rating: new FormControl<number | null>(null, [Validators.required, Validators.min(1), Validators.max(5), Validators.pattern(/^\d+$/)]),
    text: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] }),
  });
  private readonly selectedUid = toSignal(this.form.controls.uid.valueChanges, { initialValue: '' });
  readonly selectedProfile = computed(() => this.profiles().find((profile) => profile.uid === this.selectedUid()));

  ngOnInit(): void {
    void this.loadReviews();
  }

  async loadReviews(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(false);
    try {
      this.reviews.set(await this.storage.getReviews());
    } catch {
      this.loadError.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  selectTab(tab: ReviewTab): void {
    this.tab.set(tab);
    this.error.set('');
    this.message.set('');
  }

  onTabKeydown(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'list' : event.key === 'End' ? 'create' :
      this.tab() === 'list' ? 'create' : 'list';
    this.selectTab(next);
    const tabList = event.currentTarget as HTMLElement;
    tabList.querySelector<HTMLButtonElement>(`#reviews-${next}-tab`)?.focus();
  }

  async create(): Promise<void> {
    if (this.saving() || this.loading()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { uid, rating, text } = this.form.getRawValue();
    if (!this.selectedProfile()) {
      this.error.set('Vælg en gyldig klientprofil.');
      return;
    }
    if (rating === null) {
      this.form.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    this.error.set('');
    try {
      const review = await this.storage.createReview({
        uid, rating, text: text.trim(),
      });
      this.reviews.update((reviews) => [review, ...reviews]);
      this.form.reset();
      this.tab.set('list');
      this.listTab().nativeElement.focus();
      this.message.set('Anmeldelsen blev oprettet.');
      if (this.loadError()) await this.loadReviews();
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Anmeldelsen kunne ikke oprettes. Prøv igen.');
    } finally {
      this.saving.set(false);
    }
  }

  async deleteReview(id: string): Promise<void> {
    if (this.deletingId()) return;
    this.deletingId.set(id);
    this.error.set('');
    this.message.set('');
    try {
      await this.storage.deleteReview(id);
      this.reviews.update((reviews) => reviews.filter((review) => review.id !== id));
      this.confirmingId.set(null);
      this.message.set('Anmeldelsen blev slettet.');
      this.title().nativeElement.focus();
    } catch {
      this.error.set('Anmeldelsen kunne ikke slettes. Prøv igen.');
    } finally {
      this.deletingId.set(null);
    }
  }
}
