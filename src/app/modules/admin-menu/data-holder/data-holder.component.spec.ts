import { TestBed } from '@angular/core/testing';
import { AuthFunctionsService } from '@modules/auth';
import { BookingFacade } from '@modules/booking';
import { RecipesFacade } from '@modules/meal-prep';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastService } from '../../core/services/toast/toast.service';
import { AdminFunctionsService } from '../services/admin-functions.service';
import { AdminFacade } from '../store/admin.facade';
import { DataHolderComponent } from './data-holder.component';

describe('admin profile editor', () => {
  const user = {
    uid: 'user',
    firstName: 'Anna',
    lastName: 'Test',
    age: 30,
    email: 'anna@example.test',
    phoneNumber: '12345678',
    address: { street: 'Testvej', postalCode: 1000, city: 'København' },
  };
  const updateUser = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [DataHolderComponent],
      providers: [
        { provide: AdminFacade, useValue: { getUsers: () => of([user]), updateUser } },
        { provide: BookingFacade, useValue: { getBookings: () => of([]) } },
        { provide: RecipesFacade, useValue: { getRecipes: () => of([]) } },
        { provide: AuthFunctionsService, useValue: { syncUpdatedProfile: vi.fn() } },
        { provide: AdminFunctionsService, useValue: { updateUserProfile: vi.fn() } },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    });
  });

  it('opens the selected user and updates the list after saving', () => {
    const fixture = TestBed.createComponent(DataHolderComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectUser('user');
    fixture.componentInstance.openEditer();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')?.textContent).toContain('Anna Test');

    const updated = { ...user, firstName: 'Anne' };
    fixture.componentInstance.onUserSaved(updated);
    fixture.detectChanges();
    expect(updateUser).toHaveBeenCalledWith(updated);
    expect(fixture.componentInstance.selectedUser()).toEqual(updated);
    expect(fixture.nativeElement.querySelector('[role="dialog"]')?.textContent).toContain('Anne Test');
    fixture.destroy();
  });
});
