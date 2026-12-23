import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import { FirebaseOptions, initializeApp } from 'firebase/app';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import { environment } from '@environments';
import { FIREBASE_APP } from '../tokens/firebase-app.token';

export function provideFirebaseApp(config: FirebaseOptions): EnvironmentProviders {
  const isEmulator = environment.type === 'developmentFunc';
  const app = initializeApp(isEmulator ? {
    apiKey: 'demo-api-key',
    authDomain: 'demo-tbfitness.firebaseapp.com',
    projectId: 'demo-tbfitness',
    storageBucket: 'demo-tbfitness.appspot.com',
    appId: 'demo-tbfitness',
  } : config);

  if (isEmulator) {
    connectStorageEmulator(getStorage(app), '127.0.0.1', 9199);
  }

  return makeEnvironmentProviders([
    {
      provide: FIREBASE_APP,
      useValue: app,
    },
  ]);
}
