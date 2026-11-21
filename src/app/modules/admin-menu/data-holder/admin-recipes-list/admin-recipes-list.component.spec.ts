import { TestBed } from '@angular/core/testing';
import { UserProfile } from '@models/auth/interfaces';
import { DocumentFile } from '@models/storage';
import { AdminRecipesListComponent } from './admin-recipes-list.component';

describe('admin recipe cards', () => {
  const recipe: DocumentFile = {
    id: 'recipe-1',
    uid: 'user-1',
    recipeUids: ['user-1', 'user-2', 'user-3'],
    filePath: '',
    fileType: 'recipe',
    fileName: 'recipe',
    folderPath: '',
    fileUrl: 'https://example.test/recipe.jpg',
    timeCreated: '01-01-2026',
    recipe: {
      title: 'Havregrød',
      ingredients: [],
      instructions: [],
      macros: ['300', '20', '40', '10'],
    },
  };
  const user: UserProfile = {
    uid: 'user-1',
    firstName: 'Anna',
    lastName: 'Test',
    email: '',
    age: 0,
    phoneNumber: '',
    address: { city: '', postalCode: 0, street: '' },
  };

  it('displays the image, recipient summary and macros and selects the recipe', () => {
    const fixture = TestBed.createComponent(AdminRecipesListComponent);
    fixture.componentRef.setInput('recipes', [recipe]);
    fixture.componentRef.setInput('allUsers', [user]);
    fixture.componentRef.setInput('selectedRecipeId', recipe.id);
    const selected: string[] = [];
    fixture.componentInstance.recipeSelected.subscribe((id) => selected.push(id));
    fixture.detectChanges();

    const card = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(card.classList.contains('active')).toBe(true);
    expect(card.querySelector('img')?.getAttribute('src')).toBe(recipe.fileUrl);
    expect(card.textContent).toContain('Havregrød');
    expect(card.textContent).toContain('Modtager: Anna Test +2');
    expect(card.textContent).toContain('Kalorier: 300');
    expect(card.textContent).toContain('Protein: 20');
    expect(card.textContent).toContain('Kulhydrater: 40');
    expect(card.textContent).toContain('Fedt: 10');
    card.click();
    expect(selected).toEqual(['recipe-1']);
  });

  it('shows everyone, a single recipient and an unknown recipient correctly', () => {
    const fixture = TestBed.createComponent(AdminRecipesListComponent);
    fixture.componentRef.setInput('recipes', [
      { ...recipe, id: 'all', uid: 'all', recipeUids: undefined },
      { ...recipe, id: 'single', recipeUids: ['user-1'] },
      { ...recipe, id: 'unknown', recipeUids: ['missing', 'user-1'] },
    ]);
    fixture.componentRef.setInput('allUsers', [user]);
    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>;
    expect(cards[0].textContent).toContain('Modtager: Alle');
    expect(cards[1].textContent).toContain('Modtager: Anna Test');
    expect(cards[1].textContent).not.toContain('Anna Test +');
    expect(cards[2].textContent).toContain('Modtager: Ukendt bruger +1');
  });

  it('formats stored timestamps and preformatted recipe dates in Danish', () => {
    const fixture = TestBed.createComponent(AdminRecipesListComponent);
    fixture.componentRef.setInput('recipes', [
      { ...recipe, id: 'timestamp', timeCreated: 'Thu Nov 19 2026 12:34:56 GMT+0100' },
      { ...recipe, id: 'formatted', timeCreated: '05-11-2026' },
      { ...recipe, id: 'utc', timeCreated: '2026-03-29T22:30:00Z' },
      { ...recipe, id: 'invalid', timeCreated: 'not a date' },
    ]);
    fixture.detectChanges();

    const dates = fixture.nativeElement.querySelectorAll('.time-created') as NodeListOf<HTMLElement>;
    expect(dates[0].textContent).toBe('Oprettet d. 19. november 2026');
    expect(dates[1].textContent).toBe('Oprettet d. 5. november 2026');
    expect(dates[2].textContent).toBe('Oprettet d. 30. marts 2026');
    expect(dates[3].textContent).toBe('Oprettelsesdato ukendt');
  });
});
