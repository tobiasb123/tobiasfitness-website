import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import { FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { environment } from '@environments';
import { FIREBASE_APP } from '../tokens/firebase-app.token';
import { FIREBASE_AUTH } from '../tokens/firebase-auth.token';

export function provideFirebaseAuth(): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: FIREBASE_AUTH,
      useFactory: (app: FirebaseApp) => {
        const auth = getAuth(app);
        if (environment.type === 'developmentFunc') {
          connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
        }
        return auth;
      },
      deps: [FIREBASE_APP],
    },
  ]);
}
