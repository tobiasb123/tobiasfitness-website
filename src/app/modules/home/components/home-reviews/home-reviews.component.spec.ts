import { TestBed } from '@angular/core/testing';
import { HomeReviewsComponent } from './home-reviews.component';

describe('HomeReviewsComponent', () => {
  it('shows rating-based smileys in the image area and preserves uploaded photos', () => {
    const fixture = TestBed.createComponent(HomeReviewsComponent);
    fixture.componentRef.setInput('hasReviews', true);
    fixture.componentRef.setInput('reviews', [
      ...[0, 1, 2, 3, 4, 5].map((rating) => ({
        id: `plain-${rating}`, image: '', review: 'A review', name: 'Anna', age: '30', stars: String(rating),
      })),
      { id: 'photo', image: 'https://example.test/photo.jpg', review: 'Another', name: 'Bob', age: '40', stars: '4' },
    ]);
    fixture.detectChanges();
    const cards: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll('.review-card');
    const moods = ['sad', 'sad', 'neutral', 'neutral', 'happy', 'happy'];
    const colors = ['#ef4444', '#ef4444', '#f5c84c', '#f5c84c', '#22c55e', '#22c55e'];
    cards.forEach((card, index) => {
      if (index === 6) return;
      const smiley = card.querySelector('.review-image svg');
      expect(smiley?.getAttribute('data-mood')).toBe(moods[index]);
      expect(smiley?.getAttribute('aria-label')).toContain(`${index} ud af 5 stjerner`);
      expect(smiley?.querySelector('path')?.getAttribute('fill')).toBe(colors[index]);
      expect(smiley?.querySelector('path')?.getAttribute('fill-rule')).toBe('evenodd');
      expect(smiley?.querySelector('rect')).toBeNull();
      expect(smiley?.querySelectorAll('circle')).toHaveLength(0);
      expect(smiley?.querySelectorAll('path')).toHaveLength(1);
      expect(getComputedStyle(card.querySelector('.review-smiley')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(card.querySelector('.text.image-free')?.textContent).toContain('A review');
    });
    expect(cards[6].querySelector('.review-image')?.getAttribute('aria-label')).toBe('Billede af Bob');
    expect(cards[6].querySelector('svg')).toBeNull();
  });
});
