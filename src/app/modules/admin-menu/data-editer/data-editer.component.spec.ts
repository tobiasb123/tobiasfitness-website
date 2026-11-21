import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthFunctionsService } from '@modules/auth';
import { BookingFacade } from '@modules/booking';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastService } from '../../core/services/toast/toast.service';
import { AdminFunctionsService } from '../services/admin-functions.service';
import { DataEditerComponent } from './data-editer.component';

describe('DataEditerComponent', () => {
  let component: DataEditerComponent;
  let fixture: ComponentFixture<DataEditerComponent>;
  const updateUserProfile = vi.fn();
  const syncUpdatedProfile = vi.fn();
  const toast = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [DataEditerComponent],
      providers: [
        { provide: AuthFunctionsService, useValue: { syncUpdatedProfile } },
        { provide: AdminFunctionsService, useValue: { updateUserProfile } },
        { provide: ToastService, useValue: { open: toast } },
        {
          provide: BookingFacade,
          useValue: {
            getBookings: () =>
              of([
                {
                  id: 'one',
                  uid: 'user',
                  firstName: 'Anna',
                  lastName: 'Test',
                  service: 'Træning',
                  date: '2030-01-07',
                  timePeriod: {
                    start: { hour: '09', minute: '00' },
                    end: { hour: '10', minute: '00' },
                  },
                },
              ]),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DataEditerComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('selectedUser', {
      uid: 'user',
      firstName: 'Anna',
      lastName: 'Test',
      age: 30,
      email: 'anna@example.test',
      phoneNumber: '12345678',
      address: { street: 'Testvej', postalCode: 1000, city: 'København' },
    });
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps overview and profile tabs without the booking tab', () => {
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('.nav-bar button')) as HTMLButtonElement[];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['Oversigt', 'Rediger profil']);
    expect(fixture.nativeElement.textContent).toContain('Træning');

    buttons[1].click();
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('#first-name') as HTMLInputElement).value).toBe('Anna');
    expect(fixture.nativeElement.querySelector('app-data-editer-schedule-tab')).toBeNull();
    buttons[0].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Træning');
  });

  it('notifies the parent when the profile editor closes', () => {
    let closed = false;
    component.closed.subscribe(() => {
      closed = true;
    });
    component.closeEditer();
    expect(closed).toBe(true);
  });

  it('saves the selected user, not the signed-in user', async () => {
    const updated = {
      uid: 'user', firstName: 'Anne', lastName: 'Test', age: 30,
      email: 'anna@example.test', phoneNumber: '12345678',
      address: { street: 'Testvej', postalCode: 1000, city: 'København' },
    };
    updateUserProfile.mockResolvedValue(updated);
    const saved: typeof updated[] = [];
    component.saved.subscribe((user) => saved.push(user));
    component.openTab('Profil');
    fixture.detectChanges();
    const name = fixture.nativeElement.querySelector('#first-name') as HTMLInputElement;
    name.value = 'Anne';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.option-buttons .primary') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(updateUserProfile).toHaveBeenCalledWith(updated);
    expect(saved).toEqual([updated]);
    expect(syncUpdatedProfile).toHaveBeenCalledWith(updated);
    expect(component.formGroup.pristine).toBe(true);
  });

  it('prevents invalid saves and asks before discarding changes', () => {
    const closed = vi.fn();
    component.closed.subscribe(closed);
    component.openTab('Profil');
    fixture.detectChanges();
    const name = fixture.nativeElement.querySelector('#first-name') as HTMLInputElement;
    name.value = '';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.option-buttons .primary') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(updateUserProfile).not.toHaveBeenCalled();
    expect(name.getAttribute('aria-invalid')).toBe('true');
    component.closeEditer();
    fixture.detectChanges();
    expect(closed).not.toHaveBeenCalled();
    (fixture.nativeElement.querySelector('.discard-confirmation .danger') as HTMLButtonElement).click();
    expect(closed).toHaveBeenCalledOnce();
  });

  it('reports save errors without clearing edits', async () => {
    updateUserProfile.mockRejectedValue(new Error('Profilen kunne ikke gemmes.'));
    component.openTab('Profil');
    fixture.detectChanges();
    const name = fixture.nativeElement.querySelector('#first-name') as HTMLInputElement;
    name.value = 'Anne';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    component.save();
    await fixture.whenStable();
    expect(component.formGroup.dirty).toBe(true);
    expect(toast).toHaveBeenCalledWith('Profilen kunne ikke gemmes.', 'error');
  });

  it('shows only this customer’s upcoming bookings in chronological order', () => {
    const makeBooking = (id: string, uid: string, date: string) => ({
      id, uid, date, firstName: 'Anna', lastName: 'Test', email: '', phoneNumber: '',
      service: id,
      timePeriod: { start: { hour: '9', minute: '00' }, end: { hour: '10', minute: '00' } },
    });
    component.bookings.set([
      makeBooking('later', 'user', '2099-02-01'),
      makeBooking('past', 'user', '2000-01-01'),
      makeBooking('other', 'another-user', '2099-01-01'),
      makeBooking('earlier', 'user', '2099-01-02'),
    ]);
    fixture.detectChanges();
    const items = fixture.nativeElement.querySelectorAll('.booking-list li') as NodeListOf<HTMLElement>;
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('earlier');
    expect(items[0].textContent).toContain('2. januar 2099');
    expect(items[1].textContent).toContain('later');
  });
});
