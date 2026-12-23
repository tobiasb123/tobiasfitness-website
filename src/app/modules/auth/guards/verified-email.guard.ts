import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { FirebaseService } from '@modules/firebase';

export const verifiedEmailGuard: CanActivateFn = () => {
  const firebaseService = inject(FirebaseService);
  const router = inject(Router);
  const user = firebaseService.getAuth().currentUser;

  if (user?.emailVerified) {
    return true;
  }

  return router.createUrlTree(['/account-management'], {
    queryParams: { reason: 'email-verification-required' },
  });
};
