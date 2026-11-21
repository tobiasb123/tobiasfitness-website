import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import {
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { UserProfile } from '@models/auth/interfaces';
import { DocumentFile } from '@models/storage';
import { TRAINING_SECTION_LABELS, TRAINING_SECTIONS, TrainingProgram, TrainingSection } from '@models/training';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { intensityLabel, IntensityUnit, parseIntensity, repsLabel, RepsType } from '@models/training/intensity';
import { ToastService } from '../../../core/services/toast/toast.service';
import moment from '../../../core/helpers/date-time';
import { TrainingProgramService } from '../../services/training-program.service';
import { savedIntensity, validateIntensity } from '../../intensity-form';
import { repsValidator } from '../../reps-validator';

const createExerciseGroup = (
  value: {
    id?: string;
    weightDate?: string;
    section?: TrainingSection;
    name?: string;
    explanation?: string;
    imageUrl?: string;
    reps?: string;
    repsType?: RepsType;
    sets?: number;
    intensity?: string;
  } = {},
) => {
  const group = new FormGroup({
    id: new FormControl(value.id ?? crypto.randomUUID(), { nonNullable: true }),
    weightDate: new FormControl(value.weightDate ?? '', { nonNullable: true }),
    section: new FormControl<TrainingSection>(value.section ?? 'training', { nonNullable: true }),
    name: new FormControl(value.name ?? '', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    explanation: new FormControl(value.explanation ?? '', { nonNullable: true }),
    imageUrl: new FormControl(value.imageUrl ?? '', { nonNullable: true }),
    reps: new FormControl(value.reps ?? '', {
      nonNullable: true,
      validators: [repsValidator(value.reps ?? '')],
    }),
    repsType: new FormControl<RepsType>(value.repsType ?? 'reps', { nonNullable: true }),
    sets: new FormControl(value.sets ?? 3, { nonNullable: true }),
    intensity: new FormControl(parseIntensity(value.intensity ?? '').value, { nonNullable: true }),
    intensityUnit: new FormControl<IntensityUnit>(parseIntensity(value.intensity ?? '').unit, { nonNullable: true }),
    originalIntensity: new FormControl(value.intensity ?? '', { nonNullable: true }),
  }, { validators: validateIntensity });
  group.controls.intensityUnit.valueChanges.subscribe(() => {
    group.controls.intensity.setValue('');
  });
  return group;
};

type ProgramSort = 'default' | 'title' | 'user' | 'exercises-desc' | 'exercises-asc';

@Component({
  selector: 'app-training-program-editor',
  imports: [ReactiveFormsModule, CdkDropList, CdkDrag, CdkDragHandle],
  templateUrl: './training-program-editor.component.html',
  styleUrl: './training-program-editor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TrainingProgramEditorComponent implements OnInit {
  readonly repsLabel = repsLabel;
  readonly intensityLabel = intensityLabel;
  private service = inject(TrainingProgramService);
  private toast = inject(ToastService);
  private readonly emailDialog = viewChild.required<ElementRef<HTMLDialogElement>>('emailDialog');

  users = input<UserProfile[]>([]);

  readonly programs = signal<TrainingProgram[]>([]);
  readonly library = this.service.exercises;
  readonly editingId = signal<string | null>(null);
  readonly saving = signal(false);
  readonly deletingId = signal<string | null>(null);
  readonly loading = signal(true);
  readonly pickerOpen = signal(false);
  private readonly expandedIds = signal<ReadonlySet<string>>(new Set());

  isExpanded(id: string): boolean {
    return this.expandedIds().has(id);
  }

  toggleExpanded(id: string): void {
    this.expandedIds.update((ids) => {
      const next = new Set(ids);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }
  private readonly initialWeightDates = new Map<string, string>();
  readonly pickerSection = signal<TrainingSection>('training');
  readonly sectionOptions = TRAINING_SECTIONS.map((value) => ({
    value,
    label: TRAINING_SECTION_LABELS[value],
  }));
  readonly pickerSearch = signal('');
  readonly selectedIds = signal<string[]>([]);
  readonly filteredLibrary = computed(() => {
    const term = this.pickerSearch().trim().toLowerCase();

    return this.library().filter(
      (item: DocumentFile) => !term || (item.exercise?.name ?? '').toLowerCase().includes(term),
    );
  });

  readonly sortedUsers = computed(() =>
    [...this.users()].sort((a, b) =>
      `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`),
    ),
  );

  readonly programSearch = signal('');
  readonly programSort = signal<ProgramSort>('default');
  readonly programSortOptions: { value: ProgramSort; label: string }[] = [
    { value: 'default', label: 'Standard' },
    { value: 'title', label: 'Programnavn (A–Å)' },
    { value: 'user', label: 'Brugernavn (A–Å)' },
    { value: 'exercises-desc', label: 'Flest øvelser' },
    { value: 'exercises-asc', label: 'Færrest øvelser' },
  ];
  readonly visiblePrograms = computed(() => {
    const term = this.programSearch().trim().toLowerCase();
    const isCount = /^\d+$/.test(term);
    const sort = this.programSort();
    const programs = this.programs().filter(
      (program) =>
        !term ||
        (isCount && program.exercises.length === Number(term)) ||
        program.title.toLowerCase().includes(term) ||
        this.userName(program.assignedToUid).toLowerCase().includes(term),
    );

    switch (sort) {
      case 'title':
        return programs.sort((a, b) => a.title.localeCompare(b.title, 'da'));
      case 'user':
        return programs.sort((a, b) =>
          this.userName(a.assignedToUid).localeCompare(this.userName(b.assignedToUid), 'da'),
        );
      case 'exercises-desc':
        return programs.sort((a, b) => b.exercises.length - a.exercises.length);
      case 'exercises-asc':
        return programs.sort((a, b) => a.exercises.length - b.exercises.length);
      default:
        return programs;
    }
  });

  readonly exercises = new FormArray<ReturnType<typeof createExerciseGroup>>([]);
  readonly form = new FormGroup({
    assignedToUid: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    status: new FormControl<'active' | 'archived'>('active', { nonNullable: true }),
    title: new FormControl('Helkrops Program', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    clientName: new FormControl('', { nonNullable: true }),
    injuries: new FormControl('', { nonNullable: true }),
    goal: new FormControl('', { nonNullable: true }),
    startDate: new FormControl('', { nonNullable: true }),
    endDate: new FormControl('', { nonNullable: true }),
    sessionTime: new FormControl('~ 60 min', { nonNullable: true }),
    tempo: new FormControl('2 - 0 - 0 - 1', { nonNullable: true }),
    rest: new FormControl('1 min', { nonNullable: true }),
    exercises: this.exercises,
  });

  async ngOnInit(): Promise<void> {
    try {
      await Promise.all([this.refreshPrograms(), this.service.loadExercises()]);
    } catch (error) {
      this.toast.open(this.messageOf(error, 'Kunne ikke hente programmer'), 'error');
    } finally {
      this.loading.set(false);
    }
  }

  userName(uid: string): string {
    const user = this.users().find((item) => item.uid === uid);
    return user ? `${user.firstName} ${user.lastName}` : uid;
  }

  onUserChosen(): void {
    const uid = this.form.controls.assignedToUid.value;

    if (!this.form.controls.clientName.value && uid) {
      this.form.controls.clientName.setValue(this.userName(uid));
    }
  }

  addFromLibrary(): void {
    const library = new Map(this.library().map((entry: DocumentFile) => [entry.id, entry]));

    this.selectedIds()
      .map((id) => library.get(id))
      .filter((entry): entry is DocumentFile => !!entry?.exercise)
      .forEach((item) =>
        this.exercises.push(
          createExerciseGroup({
            ...item.exercise,
            imageUrl: item.fileUrl,
            section: this.pickerSection(),
          }),
        ),
      );

    this.closePicker();
  }

  openPicker(): void {
    this.selectedIds.set([]);
    this.pickerSearch.set('');
    this.pickerOpen.set(true);
  }

  closePicker(): void {
    this.pickerOpen.set(false);
    this.selectedIds.set([]);
  }

  toggleSelected(id: string): void {
    this.selectedIds.update((ids) =>
      ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id],
    );
  }

  removeExercise(index: number): void {
    this.exercises.removeAt(index);
  }

  dropExercise(event: CdkDragDrop<TrainingSection>): void {
    if (event.previousIndex === event.currentIndex) {
      return;
    }

    const sectionIndexes = this.exercises.controls
      .map((group, index) => (group.controls.section.value === event.container.data ? index : -1))
      .filter((index) => index !== -1);
    const from = sectionIndexes[event.previousIndex];
    const to = sectionIndexes[event.currentIndex];
    const group = this.exercises.at(from);

    this.exercises.removeAt(from);
    this.exercises.insert(to, group);
  }

  edit(program: TrainingProgram): void {
    this.editingId.set(program.id);
    this.exercises.clear();
    this.initialWeightDates.clear();
    program.exercises.forEach((exercise) => {
      const weightDate = exercise.weightUpdatedAt
        ? moment(exercise.weightUpdatedAt).format('YYYY-MM-DD')
        : '';

      this.initialWeightDates.set(exercise.id, weightDate);
      this.exercises.push(createExerciseGroup({ ...exercise, weightDate }));
    });
    this.form.patchValue({
      assignedToUid: program.assignedToUid,
      status: program.status,
      title: program.title,
      clientName: program.clientName,
      injuries: program.injuries,
      goal: program.goal,
      startDate: program.startDate,
      endDate: program.endDate,
      sessionTime: program.sessionTime,
      tempo: program.tempo,
      rest: program.rest,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  resetForm(): void {
    this.editingId.set(null);
    this.exercises.clear();
    this.form.reset();
  }

  async submit(): Promise<void> {
    if (this.form.invalid || this.saving() || this.deletingId()) {
      this.form.markAllAsTouched();
      return;
    }

    if (this.editingId() && this.form.controls.status.value === 'active') {
      const dialog = this.emailDialog().nativeElement;
      if (!dialog.open) {
        dialog.showModal();
      }
      return;
    }

    await this.saveProgram();
  }

  cancelEmailChoice(): void {
    this.emailDialog().nativeElement.close();
  }

  async confirmEmailChoice(sendNotification: boolean): Promise<void> {
    if (!this.emailDialog().nativeElement.open || this.saving() || this.deletingId()) {
      return;
    }
    this.emailDialog().nativeElement.close();
    await this.saveProgram(sendNotification);
  }

  private async saveProgram(sendNotification?: boolean): Promise<void> {
    if (this.form.invalid || this.saving() || this.deletingId()) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);

    try {
      const raw = this.form.getRawValue();

      const result = await this.service.saveProgram({
        ...raw,
        // Only send the date when the admin changed it, so untouched weights keep their timestamp
        exercises: raw.exercises.map(({ weightDate, intensityUnit, originalIntensity, ...exercise }) => ({
          ...exercise,
          intensity: savedIntensity(exercise.intensity, intensityUnit, originalIntensity),
          ...(weightDate && weightDate !== this.initialWeightDates.get(exercise.id)
            ? { weightUpdatedAt: weightDate }
            : {}),
        })),
        id: this.editingId() ?? undefined,
        ...(sendNotification !== undefined ? { sendNotification } : {}),
      });
      await this.refreshPrograms();
      this.resetForm();
      if (result?.notificationFailed) {
        this.toast.open('Træningsprogrammet blev gemt, men mailen kunne ikke sendes', 'warning');
      } else {
        this.toast.open('Træningsprogrammet blev gemt', 'success');
      }
    } catch (error) {
      this.toast.open(this.messageOf(error, 'Programmet kunne ikke gemmes'), 'error');
    } finally {
      this.saving.set(false);
    }
  }

  async remove(program: TrainingProgram): Promise<void> {
    if (this.deletingId() || this.saving()) {
      return;
    }
    if (!confirm(`Slet programmet "${program.title}"?`)) {
      return;
    }

    this.deletingId.set(program.id);
    try {
      await this.service.deleteProgram(program.id);
      await this.refreshPrograms();

      if (this.editingId() === program.id) {
        this.resetForm();
      }

      this.toast.open('Programmet blev slettet', 'success');
    } catch (error) {
      this.toast.open(this.messageOf(error, 'Programmet kunne ikke slettes'), 'error');
    } finally {
      this.deletingId.set(null);
    }
  }

  private async refreshPrograms(): Promise<void> {
    this.programs.set(await this.service.getAllPrograms());
  }

  private messageOf(error: unknown, fallback: string): string {
    return error instanceof Error && error.message ? error.message : fallback;
  }
}
