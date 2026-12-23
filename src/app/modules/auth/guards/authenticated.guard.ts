import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { FirebaseService } from '@modules/firebase';
import { AUTH_STATE } from '../tokens/auth-state.token';

export const authenticatedGuard: CanActivateFn = async () => {
  const authState = inject(AUTH_STATE);
  const router = inject(Router);
  const firebaseService = inject(FirebaseService);
  const auth = firebaseService.getAuth();

  await auth.authStateReady?.();

  if (authState() === 'loggedIn' && auth.currentUser) {
    return true;
  }

  return router.createUrlTree(['/signin'], {
    queryParams: { returnUrl: router.routerState.snapshot.url },
  });
};
