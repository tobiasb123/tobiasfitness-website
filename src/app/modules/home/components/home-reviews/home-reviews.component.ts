import { CommonModule } from '@angular/common';
import { Component, input, output, signal } from '@angular/core';
import { LoadingSpinnerComponent } from '../../../core/components/loading-spinner/loading-spinner.component';

export interface HomeReview {
  id: string;
  image: string;
  review: string;
  name: string;
  age: string;
  stars: string;
}

type ReviewMood = 'sad' | 'neutral' | 'happy';

const FACE_SHAPE =
  'M 200 30 a 95 95 0 1 0 0 190 a 95 95 0 1 0 0 -190 Z ' +
  'M 165 94 a 9 9 0 1 0 0 18 a 9 9 0 1 0 0 -18 Z ' +
  'M 235 94 a 9 9 0 1 0 0 18 a 9 9 0 1 0 0 -18 Z ';
const MOUTHS: Record<ReviewMood, string> = {
  sad: 'M 156 171 Q 200 122 244 171 Q 248 178 241 178 Q 200 139 159 178 Q 152 178 156 171 Z',
  neutral: 'M 160 155 H 240 a 5 5 0 0 1 0 10 H 160 a 5 5 0 0 1 0 -10 Z',
  happy: 'M 156 153 Q 200 203 244 153 Q 248 146 240 146 Q 200 187 160 146 Q 152 146 156 153 Z',
};

@Component({
  selector: 'app-home-reviews',
  imports: [LoadingSpinnerComponent, CommonModule],
  templateUrl: './home-reviews.component.html',
  styleUrl: './home-reviews.component.scss',
})
export class HomeReviewsComponent {
  reviews = input<HomeReview[]>([]);
  loading = input(false);
  loadFailed = input(false);
  hasReviews = input(false);

  createReviewRequested = output<void>();

  expandedReviewId = signal<string | null>(null);
  isDragging = signal(false);

  private dragStartX = 0;
  private scrollStartLeft = 0;
  private suppressCardClick = false;

  toNumber(i: string) {
    return Number(i);
  }

  starCount(i: string) {
    return new Array(this.toNumber(i));
  }

  reviewMood(stars: string): ReviewMood {
    const rating = Number(stars);
    return rating <= 1 ? 'sad' : rating <= 3 ? 'neutral' : 'happy';
  }

  smileyPath(mood: ReviewMood): string {
    return FACE_SHAPE + MOUTHS[mood];
  }

  createReview(): void {
    this.createReviewRequested.emit();
  }

  handleCardClick(reviewId: string): void {
    if (this.suppressCardClick) {
      this.suppressCardClick = false;
      return;
    }

    this.textReview(reviewId);
  }

  textReview(reviewId: string): void {
    this.expandedReviewId.update((activeReviewId) =>
      activeReviewId === reviewId ? null : reviewId,
    );
  }

  onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    const target = event.target as HTMLElement;
    if (target.closest('button, a, input, textarea, select')) {
      return;
    }

    const carousel = event.currentTarget as HTMLElement;
    this.dragStartX = event.clientX;
    this.scrollStartLeft = carousel.scrollLeft;
    this.suppressCardClick = false;
    this.isDragging.set(true);
    carousel.setPointerCapture(event.pointerId);
  }

  onPointerMove(event: PointerEvent): void {
    if (!this.isDragging()) {
      return;
    }

    const carousel = event.currentTarget as HTMLElement;
    const dragDistance = event.clientX - this.dragStartX;

    if (Math.abs(dragDistance) > 4) {
      this.suppressCardClick = true;
    }

    carousel.scrollLeft = this.scrollStartLeft - dragDistance;
  }

  onPointerUp(event: PointerEvent): void {
    if (!this.isDragging()) {
      return;
    }

    const carousel = event.currentTarget as HTMLElement;
    carousel.releasePointerCapture(event.pointerId);
    this.isDragging.set(false);
  }

  isReviewExpanded(reviewId: string): boolean {
    return this.expandedReviewId() === reviewId;
  }
}
