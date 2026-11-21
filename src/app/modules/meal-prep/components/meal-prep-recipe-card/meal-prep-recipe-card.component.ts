import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { DocumentFile } from '@models/storage';
import moment from '../../../core/helpers/date-time';

@Component({
  selector: 'app-meal-prep-recipe-card',
  templateUrl: './meal-prep-recipe-card.component.html',
  styleUrl: './meal-prep-recipe-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPrepRecipeCardComponent {
  recipe = input.required<DocumentFile>();
  receiverLabel = input<string>();
  active = input(false);

  selected = output<string>();
  imageLoadFailed = signal(false);
  imageUrl = computed(() => {
    if (this.imageLoadFailed()) {
      return 'upload image.png';
    }

    return (this.recipe().fileUrl || '').trim();
  });
  creationDate = computed(() => {
    const value = this.recipe().timeCreated;
    const date = /^\d{2}-\d{2}-\d{4}$/.test(value)
      ? moment(value, 'DD-MM-YYYY', true)
      : moment(new Date(value));

    return date.isValid()
      ? `Oprettet d. ${date.locale('da').format('D. MMMM YYYY')}`
      : 'Oprettelsesdato ukendt';
  });

  selectRecipe(): void {
    this.selected.emit(this.recipe().id);
  }

  onImageError(): void {
    this.imageLoadFailed.set(true);
  }
}
