import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { UserProfile } from '@models/auth/interfaces';
import { DocumentFile } from '@models/storage';
import { MealPrepRecipeCardComponent } from '../../../meal-prep/components/meal-prep-recipe-card/meal-prep-recipe-card.component';
import { getRecipeReceiverUids } from '../../../meal-prep/utils/recipe-receivers.util';

@Component({
  selector: 'app-admin-recipes-list',
  imports: [MealPrepRecipeCardComponent],
  templateUrl: './admin-recipes-list.component.html',
  styleUrl: './admin-recipes-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminRecipesListComponent {
  recipes = input<DocumentFile[]>([]);
  hasActiveSearch = input(false);
  selectedRecipeId = input<string | undefined>(undefined);
  allUsers = input<UserProfile[]>([]);

  recipeSelected = output<string>();

  selectRecipe(recipeId: string): void {
    this.recipeSelected.emit(recipeId);
  }

  isRecipeSelected(recipeId: string): boolean {
    return this.selectedRecipeId() === recipeId;
  }

  getRecipeOwnerLabel(recipe: DocumentFile): string {
    const uids = getRecipeReceiverUids(recipe);

    if (uids.includes('all')) {
      return 'Alle';
    }

    const user = this.allUsers().find((item) => item.uid === uids[0]);
    const name = user ? `${user.firstName} ${user.lastName}` : 'Ukendt bruger';
    return uids.length > 1 ? `${name} +${uids.length - 1}` : name;
  }
}
