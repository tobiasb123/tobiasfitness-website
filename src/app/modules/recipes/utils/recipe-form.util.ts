import { moveItemInArray } from '@angular/cdk/drag-drop';
import { RecipeIngredientGroup, RecipeInstructionSection, RecipeStorageNote } from '@models/storage';

export function reorderItems<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }

  const reorderedItems = [...items];
  moveItemInArray(reorderedItems, fromIndex, toIndex);
  return reorderedItems;
}

export function normalizeStorageNotes(notes: RecipeStorageNote[]): RecipeStorageNote[] {
  return notes
    .map((note) => ({
      title: note.title.trim(),
      description: note.description.trim(),
    }))
    .filter((note) => note.title.length > 0 || note.description.length > 0);
}

export function flattenIngredients(groups: RecipeIngredientGroup[]): string[] {
  return groups.flatMap((group) => group.items);
}

export function flattenInstructions(sections: RecipeInstructionSection[]): string[] {
  return sections
    .flatMap((section) => section.steps)
    .map((step) => step.description || step.title)
    .filter((value) => value.trim().length > 0);
}
