import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RecipesCreateComponent, RecipesCreatePayload } from './recipes-create.component';

describe('RecipesCreateComponent category', () => {
  let fixture: ComponentFixture<RecipesCreateComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RecipesCreateComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(RecipesCreateComponent);
    fixture.detectChanges();
  });

  it('requires a receiver and includes per-receiver categories in the upload payload', () => {
    const component = fixture.componentInstance;
    expect(fixture.nativeElement.textContent).toContain('Næringsindhold pr. portion');
    const fileInput: HTMLInputElement = fixture.nativeElement.querySelector('input[type="file"]');
    const file = new File(['image'], 'meal.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [file] });
    component.titleControl.setValue('Meal');
    component.noteControl.setValue(' Recipe note ');
    let payload: RecipesCreatePayload | undefined;
    component.submitCreate.subscribe((value) => (payload = value));
    component.onSubmit(new Event('submit') as SubmitEvent);
    expect(payload).toBeUndefined();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Tilføj mindst én modtager');
    component.assignments.set([
      { uid: 'user-1', category: 'snack' },
      { uid: 'user-2', category: 'dinner' },
    ]);
    component.onSubmit(new Event('submit') as SubmitEvent);
    expect(payload?.receiverUids).toEqual(['user-1', 'user-2']);
    expect(payload?.recipe.category).toBe('snack');
    expect(payload?.recipe.receiverCategories).toEqual({ 'user-1': 'snack', 'user-2': 'dinner' });
    expect(payload?.recipe.note).toBe('Recipe note');
    expect(payload?.file).toBe(file);
    component.resetForm();
    expect(component.assignments()).toEqual([]);
  });

  it('adds a receiver through the step-by-step flow', () => {
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('receiverOptions', [
      { uid: 'user-1', firstName: 'Anna', lastName: 'Hansen' },
    ]);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const click = (selector: string) => {
      (root.querySelector(selector) as HTMLElement).click();
      fixture.detectChanges();
    };

    click('.add-button');
    const options = root.querySelectorAll('.option');
    (options[options.length - 1] as HTMLElement).click();
    fixture.detectChanges();
    expect(root.querySelector('.selected-card')?.textContent).toContain('Anna Hansen');
    expect(root.querySelectorAll('.category-button')).toHaveLength(4);
    expect((root.querySelector('.primary') as HTMLButtonElement).disabled).toBe(true);
    click('.category-button');
    click('.category-button');
    expect((root.querySelector('.primary') as HTMLButtonElement).disabled).toBe(true);
    click('.category-button');
    click('.primary');

    expect(component.assignments()).toEqual([{ uid: 'user-1', category: 'breakfast' }]);
    expect(root.querySelector('.summary-item')?.textContent).toContain('Morgenmad');

    click('.summary-toggle');
    const buttons = root.querySelectorAll('.summary-item .category-button');
    expect(buttons).toHaveLength(4);
    (buttons[3] as HTMLElement).click();
    fixture.detectChanges();
    expect(component.assignments()).toEqual([{ uid: 'user-1', category: 'snack' }]);
    expect(root.querySelector('.summary-item')?.textContent).toContain('Snack');
  });

  it('saves normalized groups, instructions, and storage notes for new recipes', () => {
    const component = fixture.componentInstance;
    const fileInput: HTMLInputElement = fixture.nativeElement.querySelector('input[type="file"]');
    const file = new File(['image'], 'meal.png');
    Object.defineProperty(fileInput, 'files', { value: [file] });
    component.titleControl.setValue('Meal');
    component.assignments.set([{ uid: 'all', category: 'lunch' }]);
    component.ingredientGroups.set([
      { title: ' ', items: [' Rice ', ' '] },
      { title: 'Empty', items: [' '] },
    ]);
    component.instructionSections.set([
      {
        title: ' ',
        steps: [{ title: ' Stir ', description: ' ' }, { title: '', description: ' Mix ' }],
      },
      { title: 'Empty', steps: [{ title: '', description: '' }] },
    ]);
    component.storageNotes.set([
      { title: ' Cold ', description: ' Fridge ' },
      { title: ' ', description: '' },
    ]);
    let payload: RecipesCreatePayload | undefined;
    component.submitCreate.subscribe((value) => (payload = value));
    component.onSubmit(new Event('submit') as SubmitEvent);
    expect(payload?.recipe).toEqual(
      expect.objectContaining({
        ingredientGroups: [{ title: 'Ingrediensgruppe 1', items: ['Rice'] }],
        instructionSections: [
          {
            title: 'Sektion 1',
            steps: [{ title: 'Stir', description: '' }, { title: '', description: 'Mix' }],
          },
        ],
        storageNotes: [{ title: 'Cold', description: 'Fridge' }],
        ingredients: ['Rice'],
        instructions: ['Stir', 'Mix'],
      }),
    );
  });

  it('reorders ingredients and instruction steps using their drag handles', () => {
    const component = fixture.componentInstance;
    const group = { title: 'Seasoning', items: ['Salt', 'Pepper'] };
    const section = {
      title: 'Preparation',
      steps: [
        { title: 'First', description: 'First step' },
        { title: 'Second', description: 'Second step' },
      ],
    };
    component.ingredientGroups.set([group]);
    component.instructionSections.set([section]);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('.drag-handle')).toHaveLength(4);
    component.reorderIngredients(group, 0, 1);
    component.reorderInstructionSteps(section, 1, 0);

    expect(component.ingredientGroups()[0].items).toEqual(['Pepper', 'Salt']);
    expect(component.instructionSections()[0].steps.map((step) => step.title)).toEqual([
      'Second',
      'First',
    ]);
  });
});
