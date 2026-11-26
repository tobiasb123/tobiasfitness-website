import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthFunctionsService } from '@modules/auth';
import { DocumentFile } from '@models/storage';
import { StorageFunctions } from '../../services/storage-functions.service';
import { vi } from 'vitest';
import { MealPrepViewComponent } from './meal-prep-view.component';

describe('MealPrepViewComponent', () => {
  const authFunctions = { currentUserProfile: signal({ uid: 'customer-1' }) };
  const storageFunctions = {
    getMyRecipeNote: vi.fn().mockResolvedValue('My private note'),
    saveMyRecipeNote: vi.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    storageFunctions.getMyRecipeNote.mockResolvedValue('My private note');
    await TestBed.configureTestingModule({
      imports: [MealPrepViewComponent],
      providers: [
        { provide: AuthFunctionsService, useValue: authFunctions },
        { provide: StorageFunctions, useValue: storageFunctions },
      ],
    }).compileComponents();
  });

  it('renders legacy and structured recipe data when the input changes', () => {
    const fixture = TestBed.createComponent(MealPrepViewComponent);
    const document: DocumentFile = {
      id: 'recipe-1',
      uid: 'all',
      filePath: '',
      fileType: 'recipe',
      fileName: '',
      folderPath: '',
      fileUrl: '',
      timeCreated: '',
      recipe: {
        title: 'Legacy',
        ingredients: ['Rice'],
        instructions: ['Cook'],
        macros: ['100', '5', '20', '1'],
      },
    };

    fixture.componentRef.setInput('visible', true);
    fixture.componentRef.setInput('recipe', document);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(fixture.nativeElement.textContent).toContain('Rice');
    expect(fixture.nativeElement.textContent).toContain('Cook');
    expect(fixture.nativeElement.textContent).toContain('100');
    expect(fixture.nativeElement.querySelector('.instruction-steps li').textContent).toContain(
      'Cook',
    );
    const originalGroups = component.ingredientGroups();
    fixture.detectChanges();
    expect(component.ingredientGroups()).toBe(originalGroups);

    fixture.componentRef.setInput('recipe', {
      ...document,
      recipe: {
        ...document.recipe,
        ingredientGroups: [{ title: 'Group', items: ['Beans'] }],
        instructionSections: [
          {
            title: 'Steps',
            steps: [
              { title: 'A longer step title', description: 'Mix thoroughly' },
              { title: '', description: 'Cook' },
              { title: 'Finish', description: '' },
            ],
          },
        ],
        nutritionPerServing: [{ name: 'Fiber', value: '10', unit: 'g' }],
        storageNotes: [{ title: ' Cold ', description: ' Refrigerate ' }],
      },
    });
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Beans');
    expect(text).toContain('Mix');
    expect(text).toContain('Fiber');
    expect(text).toContain('Refrigerate');
    expect(text).not.toContain('Rice');
    expect(component.storageNotes()).toEqual([{ title: 'Cold', description: 'Refrigerate' }]);

    const steps: NodeListOf<HTMLLIElement> =
      fixture.nativeElement.querySelectorAll('.instruction-steps > li');
    expect(steps.length).toBe(3);
    expect(steps[0].querySelector('strong')?.textContent).toBe('A longer step title:');
    expect(steps[0].querySelector('.instruction-step-description')?.textContent).toBe(
      'Mix thoroughly',
    );
    expect(steps[1].querySelector('strong')).toBeNull();
    expect(steps[1].textContent).toContain('Cook');
    expect(steps[2].querySelector('strong')?.textContent).toBe('Finish:');
    expect(steps[2].querySelector('.instruction-step-description')).toBeNull();
  });

  it('loads and saves the signed-in customer note independently from the shared recipe', async () => {
    const fixture = TestBed.createComponent(MealPrepViewComponent);
    const document: DocumentFile = {
      id: 'recipe-1',
      uid: 'all',
      filePath: '',
      fileType: 'recipe',
      fileName: '',
      folderPath: '',
      fileUrl: '',
      timeCreated: '',
      recipe: {
        title: 'Meal',
        note: 'Coach note',
        ingredients: [],
        instructions: [],
        macros: [],
      },
    };

    fixture.componentRef.setInput('visible', true);
    fixture.componentRef.setInput('recipe', document);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(storageFunctions.getMyRecipeNote).toHaveBeenCalledWith('recipe-1');
    expect(component.personalNote()).toBe('My private note');
    expect(fixture.nativeElement.textContent).toContain('Coach note');
    expect(fixture.nativeElement.querySelector('#personal-recipe-note')).not.toBeNull();

    component.updatePersonalNote('New private note');
    await component.savePersonalNote();
    expect(storageFunctions.saveMyRecipeNote).toHaveBeenCalledWith(
      'recipe-1',
      'New private note',
    );
    expect(component.personalNoteSaved()).toBe(true);
    expect(document.recipe?.note).toBe('Coach note');
  });
});
