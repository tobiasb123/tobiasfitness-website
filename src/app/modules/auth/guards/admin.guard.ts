import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthFunctionsService } from '../services/auth-functions/auth-functions.service';
import { FirebaseService } from '@modules/firebase';

export const adminGuard: CanActivateFn = async () => {
  const authFunctions = inject(AuthFunctionsService);
  const router = inject(Router);
  const firebaseService = inject(FirebaseService);
  await firebaseService.getAuth().authStateReady?.();

  return authFunctions.currentUserProfile()?.admin
    ? true
    : router.createUrlTree(['/']);
};
