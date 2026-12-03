import { DocumentFile, RecipeCategory } from '@models/storage';

export interface RecipeReceiverAssignment {
  uid: string;
  category: RecipeCategory | '';
}

export function toReceiverAssignments(document: DocumentFile): RecipeReceiverAssignment[] {
  const categories = document.recipe?.receiverCategories;

  return getRecipeReceiverUids(document).map((uid) => ({
    uid,
    category: categories?.[uid] ?? document.recipe?.category ?? '',
  }));
}

export function toReceiverCategories(
  assignments: RecipeReceiverAssignment[],
): Record<string, RecipeCategory> | undefined {
  const entries: [string, RecipeCategory][] = [];

  for (const { uid, category } of assignments) {
    if (category !== '') {
      entries.push([uid, category]);
    }
  }

  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function getRecipeCategoryForUser(
  document: Pick<DocumentFile, 'recipe'>,
  userUid: string | undefined,
): RecipeCategory | undefined {
  const categories = document.recipe?.receiverCategories;

  return (
    (userUid ? categories?.[userUid] : undefined) ?? categories?.['all'] ?? document.recipe?.category
  );
}

export function getRecipeReceiverUids(document: Pick<DocumentFile, 'uid' | 'recipeUids'>): string[] {
  if (document.recipeUids?.length) {
    return document.recipeUids;
  }

  return [document.uid || 'all'];
}

export function isRecipeForUser(
  document: Pick<DocumentFile, 'uid' | 'recipeUids'>,
  userUid: string,
): boolean {
  return getRecipeReceiverUids(document).includes(userUid);
}

export function toRecipeReceiverFields(uids: string[]): Pick<DocumentFile, 'uid' | 'recipeUids'> {
  if (!uids.length || uids.includes('all')) {
    return { uid: 'all' };
  }

  return { uid: uids[0], recipeUids: uids };
}
