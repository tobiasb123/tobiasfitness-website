import { TestBed } from '@angular/core/testing';
import { UserProfile } from '@models/auth/interfaces';
import { AdminProfilesListComponent } from './admin-profiles-list.component';

describe('admin profile selection', () => {
  const profile: UserProfile = {
    uid: 'first',
    firstName: 'Anna',
    lastName: 'Test',
    email: '',
    age: 0,
    phoneNumber: '',
    address: { city: '', postalCode: 0, street: '' },
  };

  it('marks the selected profile and updates when selection changes', () => {
    const fixture = TestBed.createComponent(AdminProfilesListComponent);
    fixture.componentRef.setInput('profiles', [profile, { ...profile, uid: 'second' }]);
    fixture.componentRef.setInput('selectedProfileId', 'first');
    const selected: string[] = [];
    fixture.componentInstance.profileSelected.subscribe((uid) => selected.push(uid));
    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>;
    expect(cards[0].classList.contains('selected')).toBe(true);
    expect(cards[0].getAttribute('aria-current')).toBe('true');
    expect(cards[1].classList.contains('selected')).toBe(false);
    cards[1].click();
    expect(selected).toEqual(['second']);

    fixture.componentRef.setInput('selectedProfileId', 'second');
    fixture.detectChanges();
    expect(cards[0].classList.contains('selected')).toBe(false);
    expect(cards[0].hasAttribute('aria-current')).toBe(false);
    expect(cards[1].classList.contains('selected')).toBe(true);
    expect(cards[1].getAttribute('aria-current')).toBe('true');
  });
});
