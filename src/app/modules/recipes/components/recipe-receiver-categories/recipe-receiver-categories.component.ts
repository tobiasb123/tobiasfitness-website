import { ChangeDetectionStrategy, Component, computed, input, model, signal } from '@angular/core';
import { UserProfile } from '@models/auth/interfaces';
import { RECIPE_CATEGORIES, RecipeCategory } from '@models/storage';
import { RecipeReceiverAssignment } from '../../utils/recipe-receivers.util';

const ALL_RECEIVERS = 'all';

@Component({
  selector: 'app-recipe-receiver-categories',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './recipe-receiver-categories.component.html',
  styleUrl: './recipe-receiver-categories.component.scss',
})
export class RecipeReceiverCategoriesComponent {
  readonly assignments = model<RecipeReceiverAssignment[]>([]);
  readonly users = input<UserProfile[]>([]);
  readonly showError = input(false);

  readonly categories = RECIPE_CATEGORIES;
  readonly isAdding = signal(false);
  readonly expandedUid = signal<string | null>(null);
  readonly dropdownOpen = signal(false);
  readonly query = signal('');
  readonly draftUid = signal<string | null>(null);
  readonly draftCategory = signal<RecipeCategory | ''>('');

  readonly availableUsers = computed(() => {
    const taken = new Set(this.assignments().map((assignment) => assignment.uid));
    const query = this.query().trim().toLowerCase();
    const queryDigits = query.replace(/\D/g, '');

    return this.users().filter((user) => {
      if (taken.has(user.uid)) {
        return false;
      }

      if (!query) {
        return true;
      }

      const haystack = `${user.firstName} ${user.lastName} ${user.email ?? ''}`.toLowerCase();
      const phone = (user.phoneNumber ?? '').replace(/\D/g, '');
      return haystack.includes(query) || (!!queryDigits && phone.includes(queryDigits));
    });
  });

  // "Alle" is exclusive: it can only be the sole receiver.
  readonly canAddAll = computed(() => this.assignments().length === 0);
  readonly canAddMore = computed(() => {
    const assigned = this.assignments();

    return (
      !assigned.some((assignment) => assignment.uid === ALL_RECEIVERS) &&
      (assigned.length === 0 ||
        this.users().some((user) => !assigned.some((assignment) => assignment.uid === user.uid)))
    );
  });
  readonly draftLabel = computed(() => this.labelFor(this.draftUid()));
  readonly draftInitials = computed(() => this.initialsFor(this.draftUid()));
  readonly canCommit = computed(() => this.draftUid() !== null && this.draftCategory() !== '');

  startAdding(): void {
    this.isAdding.set(true);
    this.dropdownOpen.set(true);
    this.query.set('');
    this.draftUid.set(null);
    this.draftCategory.set('');
  }

  cancelAdding(): void {
    this.isAdding.set(false);
    this.dropdownOpen.set(false);
    this.draftUid.set(null);
    this.draftCategory.set('');
  }

  toggleDropdown(): void {
    this.dropdownOpen.update((open) => !open);
  }

  closeDropdown(): void {
    this.dropdownOpen.set(false);
  }

  setQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  selectReceiver(uid: string): void {
    this.draftUid.set(uid);
    this.dropdownOpen.set(false);
  }

  clearDraftReceiver(): void {
    this.draftUid.set(null);
    this.draftCategory.set('');
    this.dropdownOpen.set(true);
  }

  toggleDraftCategory(category: RecipeCategory): void {
    this.draftCategory.update((current) => (current === category ? '' : category));
  }

  commitDraft(): void {
    const uid = this.draftUid();
    const category = this.draftCategory();

    if (uid === null || category === '') {
      return;
    }

    this.assignments.update((current) => [...current, { uid, category }]);
    this.cancelAdding();
  }

  removeAssignment(uid: string): void {
    this.assignments.update((current) => current.filter((assignment) => assignment.uid !== uid));
    if (this.expandedUid() === uid) {
      this.expandedUid.set(null);
    }
  }

  toggleExpanded(uid: string): void {
    this.expandedUid.update((current) => (current === uid ? null : uid));
  }

  setAssignmentCategory(uid: string, category: RecipeCategory): void {
    this.assignments.update((current) =>
      current.map((assignment) => (assignment.uid === uid ? { ...assignment, category } : assignment)),
    );
  }

  labelFor(uid: string | null): string {
    if (uid === null) {
      return '';
    }

    if (uid === ALL_RECEIVERS) {
      return 'Alle';
    }

    const user = this.users().find((item) => item.uid === uid);
    return user ? `${user.firstName} ${user.lastName}`.trim() : 'Ukendt bruger';
  }

  categoryLabel(category: RecipeCategory | ''): string {
    return this.categories.find((item) => item.value === category)?.label ?? 'Ikke kategoriseret';
  }

  initialsFor(uid: string | null): string {
    if (uid === null) {
      return '';
    }

    if (uid === ALL_RECEIVERS) {
      return '★';
    }

    const user = this.users().find((item) => item.uid === uid);
    return user ? `${user.firstName?.[0] ?? ''}${user.lastName?.[0] ?? ''}`.toUpperCase() : '?';
  }
}
