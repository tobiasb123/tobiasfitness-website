export interface Review {
  fullName: string;
  age: number;
  rating: number;
  text: string;
}

export interface CreateAdminReviewInput {
  uid: string;
  rating: number;
  text: string;
}
