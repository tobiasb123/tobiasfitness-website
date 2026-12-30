import { Route } from '@angular/router';
import { adminGuard, authenticatedGuard, verifiedEmailGuard } from '@modules/auth';

export interface RouteExt extends Route {
  displayName?: string;
  showInNavList?: boolean;
}

export const routes: RouteExt[] = [
  {
    path: '',
    loadComponent: () =>
      import('./modules/home/components/home.component').then((m) => m.HomeComponent),
    pathMatch: 'full',
  },
  {
    path: 'admin-menu',
    loadComponent: () =>
      import('./modules/admin-menu/admin-menu.component').then((m) => m.AdminMenuComponent),
    displayName: 'Admin-Menu',
    showInNavList: true,
    canActivate: [authenticatedGuard, adminGuard],
  },
  {
    path: 'recipes',
    loadComponent: () =>
      import('./modules/recipes/recipes.component').then((m) => m.RecipesComponent),
    displayName: 'Opskrifter',
    showInNavList: true,
  },
  {
    path: 'training-program',
    loadComponent: () =>
      import('./modules/training-program/training-program.component').then(
        (m) => m.TrainingProgramComponent,
      ),
    displayName: 'Træningsprogram',
    showInNavList: true,
    canActivate: [authenticatedGuard],
  },
  {
    path: 'prices',
    loadComponent: () =>
      import('./modules/prices/components/prices.component').then((m) => m.PricesComponent),
    displayName: 'Priser',
    showInNavList: true,
  },
  {
    path: 'booking',
    loadComponent: () =>
      import('./modules/booking/components/booking.component').then((m) => m.BookingComponent),
    displayName: 'Bestil Tid',
    showInNavList: true,
    canActivate: [authenticatedGuard],
  },
  {
    path: 'booking/contract',
    loadComponent: () =>
      import('./modules/contracts/contract.component').then((m) => m.ContractComponent),
    canActivate: [authenticatedGuard, verifiedEmailGuard],
  },
  {
    path: 'booking/confirmation/:id',
    loadComponent: () =>
      import('./modules/booking/components/booking-detail.component').then(
        (m) => m.BookingDetailComponent,
      ),
    canActivate: [authenticatedGuard],
  },
  {
    path: 'profile/bookings',
    loadComponent: () =>
      import('./modules/account-management/account-management.component').then(
        (m) => m.AccountManagementComponent,
      ),
    canActivate: [authenticatedGuard],
  },
  {
    path: 'profile/bookings/:id',
    loadComponent: () =>
      import('./modules/booking/components/booking-detail.component').then(
        (m) => m.BookingDetailComponent,
      ),
    canActivate: [authenticatedGuard],
  },
  {
    path: 'profile/bookings/:id/reschedule',
    loadComponent: () =>
      import('./modules/account-management/account-management.component').then(
        (m) => m.AccountManagementComponent,
      ),
    canActivate: [authenticatedGuard],
  },
  {
    path: 'booking/guardian/:token',
    loadComponent: () =>
      import('./modules/contracts/contract.component').then((m) => m.ContractComponent),
  },
  {
    path: 'profile/guardian-test-consents',
    loadComponent: () =>
      import('./modules/contracts/guardian-test-consents.component').then((m) => m.GuardianTestConsentsComponent),
    canActivate: [authenticatedGuard],
  },
  {
    path: 'profile/contracts',
    loadComponent: () =>
      import('./modules/contracts/contract.component').then((m) => m.ContractComponent),
    canActivate: [authenticatedGuard],
  },
  {
    path: 'profile/contracts/:id',
    loadComponent: () =>
      import('./modules/contracts/contract.component').then((m) => m.ContractComponent),
    canActivate: [authenticatedGuard],
  },
  {
    path: 'signup',
    loadComponent: () =>
      import('./modules/signup/components/signup.component').then((m) => m.SignupComponent),
    displayName: 'Konto',
    showInNavList: true,
  },
  {
    path: 'signin',
    loadComponent: () =>
      import('./modules/signin/components/signin.component').then((m) => m.SigninComponent),
    displayName: 'Konto',
    showInNavList: false,
  },
  {
    path: 'account-management',
    loadComponent: () =>
      import('./modules/account-management/account-management.component').then(
        (m) => m.AccountManagementComponent,
      ),
    displayName: 'account-management',
    showInNavList: false,
    canActivate: [authenticatedGuard],
  },
  {
    path: 'create-review',
    loadComponent: () =>
      import('./modules/create-review/create-review.component').then(
        (m) => m.CreateReviewComponent,
      ),
    displayName: 'create-review',
    showInNavList: false,
  },
];
