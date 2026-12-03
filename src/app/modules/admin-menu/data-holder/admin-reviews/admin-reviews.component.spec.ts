import { TestBed } from '@angular/core/testing';
import { UserProfile } from '@models/auth/interfaces';
import { DocumentFile } from '@models/storage';
import { vi } from 'vitest';
import { StorageFunctions } from '../../../recipes/services/storage-functions.service';
import { AdminReviewsComponent } from './admin-reviews.component';

const review: DocumentFile = {
  id: 'review-1', uid: 'client-1', filePath: '', fileName: '', folderPath: '', fileUrl: '',
  fileType: 'review', timeCreated: '', review: { fullName: 'Anna Jensen', age: 30, rating: 5, text: 'Great' },
};
const profile: UserProfile = {
  uid: 'client-1', firstName: 'Anna', lastName: 'Jensen', age: 30, email: 'anna@example.test',
  phoneNumber: '', address: { street: '', postalCode: 0, city: '' },
};

describe('AdminReviewsComponent', () => {
  it('creates a review without an image and lists it', async () => {
    const storage = {
      getReviews: vi.fn().mockResolvedValue([]),
      createReview: vi.fn().mockResolvedValue(review),
      deleteReview: vi.fn(),
    };
    TestBed.configureTestingModule({ providers: [{ provide: StorageFunctions, useValue: storage }] });
    const fixture = TestBed.createComponent(AdminReviewsComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    const component = fixture.componentInstance;
    component.selectTab('create');
    fixture.detectChanges();
    const select: HTMLSelectElement = fixture.nativeElement.querySelector('#review-profile');
    select.value = profile.uid;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#reviews-create-panel').textContent).toContain('Anna Jensen · Alder: 30');
    component.form.patchValue({ rating: 5, text: ' Great ' });
    await component.create();
    fixture.detectChanges();
    expect(storage.createReview).toHaveBeenCalledWith({ uid: profile.uid, rating: 5, text: 'Great' });
    expect(fixture.nativeElement.querySelector('#reviews-list-panel').textContent).toContain('Anna');
    expect(component.tab()).toBe('list');
  });

  it('does not submit invalid input and retains a review if deletion fails', async () => {
    const storage = {
      getReviews: vi.fn().mockResolvedValue([review]),
      createReview: vi.fn(),
      deleteReview: vi.fn().mockRejectedValue(new Error('offline')),
    };
    TestBed.configureTestingModule({ providers: [{ provide: StorageFunctions, useValue: storage }] });
    const fixture = TestBed.createComponent(AdminReviewsComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    const component = fixture.componentInstance;
    component.form.setValue({ uid: '', rating: 5, text: 'Review' });
    await component.create();
    expect(storage.createReview).not.toHaveBeenCalled();
    component.form.controls.uid.setValue('missing');
    await component.create();
    expect(storage.createReview).not.toHaveBeenCalled();
    await component.deleteReview(review.id);
    fixture.detectChanges();
    expect(component.reviews()).toEqual([review]);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('ikke slettes');
    storage.deleteReview.mockResolvedValue(undefined);
    await component.deleteReview(review.id);
    expect(component.reviews()).toEqual([]);
  });

  it('reports list loading failures and retries', async () => {
    const getReviews = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue([review]);
    TestBed.configureTestingModule({ providers: [{ provide: StorageFunctions, useValue: { getReviews } }] });
    const fixture = TestBed.createComponent(AdminReviewsComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loadError()).toBe(true));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('ikke hentes');
    await fixture.componentInstance.loadReviews();
    expect(fixture.componentInstance.reviews()).toEqual([review]);
    expect(fixture.componentInstance.loadError()).toBe(false);
  });

  it('switches tabs with the keyboard and displays existing review images', async () => {
    const photo = { ...review, fileUrl: 'https://example.test/photo.jpg' };
    TestBed.configureTestingModule({
      providers: [{ provide: StorageFunctions, useValue: { getReviews: vi.fn().mockResolvedValue([photo]) } }],
    });
    const fixture = TestBed.createComponent(AdminReviewsComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.review-image')?.getAttribute('src')).toBe(photo.fileUrl);
    const listTab: HTMLButtonElement = fixture.nativeElement.querySelector('#reviews-list-tab');
    listTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.tab()).toBe('create');
    expect(fixture.nativeElement.querySelector('#reviews-create-tab').getAttribute('aria-selected')).toBe('true');
  });
});
