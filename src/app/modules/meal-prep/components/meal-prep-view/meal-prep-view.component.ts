import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  DocumentFile,
  Recipe,
  RecipeIngredientGroup,
  RecipeInstructionSection,
  RecipeNutritionRow,
  RecipeStorageNote,
} from '@models/storage';
import { AuthFunctionsService } from '@modules/auth';
import { StorageFunctions } from '../../services/storage-functions.service';

@Component({
  selector: 'app-meal-prep-view',
  templateUrl: './meal-prep-view.component.html',
  styleUrl: './meal-prep-view.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPrepViewComponent {
  recipe = input<DocumentFile | null>(null);
  visible = input(false);
  private readonly authFunctions = inject(AuthFunctionsService);
  private readonly storageFunctions = inject(StorageFunctions);

  readonly ingredientGroups = computed(() => this.getIngredientGroups(this.recipe()?.recipe));
  readonly instructionSections = computed(() => this.getInstructionSections(this.recipe()?.recipe));
  readonly nutritionRows = computed(() => this.getNutritionRows(this.recipe()?.recipe));
  readonly storageNotes = computed(() => this.getStorageNotes(this.recipe()?.recipe));
  readonly userProfile = this.authFunctions.currentUserProfile;
  readonly personalNote = signal('');
  readonly personalNoteLoading = signal(false);
  readonly personalNoteSaving = signal(false);
  readonly personalNoteError = signal('');
  readonly personalNoteSaved = signal(false);
  private noteLoadVersion = 0;

  private readonly personalNoteEffect = effect(() => {
    const recipe = this.recipe();
    const uid = this.userProfile()?.uid;
    const loadVersion = ++this.noteLoadVersion;

    this.personalNote.set('');
    this.personalNoteSaved.set(false);
    this.personalNoteError.set('');

    if (!recipe?.recipe || !this.visible() || !uid) {
      this.personalNoteLoading.set(false);
      return;
    }

    this.personalNoteLoading.set(true);
    void this.loadPersonalNote(recipe.id, uid, loadVersion);
  });

  updatePersonalNote(note: string): void {
    this.personalNote.set(note);
    this.personalNoteSaved.set(false);
    this.personalNoteError.set('');
  }

  updatePersonalNoteFromEvent(event: Event): void {
    if (event.target instanceof HTMLTextAreaElement) {
      this.updatePersonalNote(event.target.value);
    }
  }

  async savePersonalNote(): Promise<void> {
    const recipe = this.recipe();
    const uid = this.userProfile()?.uid;

    if (!recipe?.recipe || !uid || this.personalNoteSaving()) {
      return;
    }

    const recipeId = recipe.id;
    this.personalNoteSaving.set(true);
    this.personalNoteError.set('');

    try {
      await this.storageFunctions.saveMyRecipeNote(recipeId, this.personalNote());
      if (this.recipe()?.id === recipeId && this.userProfile()?.uid === uid) {
        this.personalNoteSaved.set(true);
      }
    } catch {
      if (this.recipe()?.id === recipeId && this.userProfile()?.uid === uid) {
        this.personalNoteError.set('Kunne ikke gemme din note. Prøv igen.');
      }
    } finally {
      this.personalNoteSaving.set(false);
    }
  }

  async retryPersonalNoteLoad(): Promise<void> {
    const recipe = this.recipe();
    const uid = this.userProfile()?.uid;

    if (!recipe?.recipe || !uid || this.personalNoteLoading()) {
      return;
    }

    const loadVersion = ++this.noteLoadVersion;
    this.personalNoteLoading.set(true);
    this.personalNoteError.set('');
    await this.loadPersonalNote(recipe.id, uid, loadVersion);
  }

  private async loadPersonalNote(recipeId: string, uid: string, loadVersion: number): Promise<void> {
    try {
      const note = await this.storageFunctions.getMyRecipeNote(recipeId);
      if (loadVersion === this.noteLoadVersion && this.userProfile()?.uid === uid) {
        this.personalNote.set(note);
      }
    } catch {
      if (loadVersion === this.noteLoadVersion && this.userProfile()?.uid === uid) {
        this.personalNoteError.set('Kunne ikke hente din note. Prøv igen.');
      }
    } finally {
      if (loadVersion === this.noteLoadVersion) {
        this.personalNoteLoading.set(false);
      }
    }
  }

  private getIngredientGroups(recipe: Recipe | undefined): RecipeIngredientGroup[] {
    if (!recipe) {
      return [];
    }

    if (recipe.ingredientGroups && recipe.ingredientGroups.length > 0) {
      return recipe.ingredientGroups;
    }

    const ingredients = recipe.ingredients || [];

    if (ingredients.length === 0) {
      return [];
    }

    return [{ title: 'Ingredienser', items: ingredients }];
  }

  private getInstructionSections(recipe: Recipe | undefined): RecipeInstructionSection[] {
    if (!recipe) {
      return [];
    }

    if (recipe.instructionSections && recipe.instructionSections.length > 0) {
      return recipe.instructionSections;
    }

    const instructions = recipe.instructions || [];

    if (instructions.length === 0) {
      return [];
    }

    return [
      {
        title: 'Fremgangsmåde',
        steps: instructions.map((description) => ({ title: '', description })),
      },
    ];
  }

  private getNutritionRows(recipe: Recipe | undefined): RecipeNutritionRow[] {
    if (!recipe) {
      return [];
    }

    if (recipe.nutritionPerServing && recipe.nutritionPerServing.length > 0) {
      return recipe.nutritionPerServing;
    }

    const macros = recipe.macros || [];
    return [
      { name: 'Kalorier', value: macros[0] || '-', unit: 'kcal' },
      { name: 'Protein', value: macros[1] || '-', unit: 'g' },
      { name: 'Kulhydrat', value: macros[2] || '-', unit: 'g' },
      { name: 'Fedt', value: macros[3] || '-', unit: 'g' },
    ];
  }

  private getStorageNotes(recipe: Recipe | undefined): RecipeStorageNote[] {
    if (!recipe?.storageNotes || recipe.storageNotes.length === 0) {
      return [];
    }

    return recipe.storageNotes.map((note) => ({
      title: (note.title || '').trim(),
      description: (note.description || '').trim(),
    }));
  }
}
