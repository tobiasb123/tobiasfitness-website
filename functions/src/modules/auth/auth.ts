import { BaseProfile, UserProfile } from '@models/auth/interfaces';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/https';
import { createAuthEndpoint } from '../../shared/http';
import { getUser } from './common/auth.common';

const firestore = getFirestore();
const usersCollection = firestore.collection('users');

export const register = createAuthEndpoint(async (req, res, user) => {
  const data = req.body as BaseProfile;
  if (
    typeof data.dateOfBirth !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(data.dateOfBirth)
  ) {
    throw new HttpsError('invalid-argument', 'Fødselsdatoen er ugyldig');
  }
  const birthDate = new Date(`${data.dateOfBirth}T00:00:00Z`);
  if (Number.isNaN(birthDate.getTime())) {
    throw new HttpsError('invalid-argument', 'Fødselsdatoen er ugyldig');
  }
  const today = new Date();
  let age = today.getUTCFullYear() - birthDate.getUTCFullYear();
  if (
    today.getUTCMonth() < birthDate.getUTCMonth() ||
    (today.getUTCMonth() === birthDate.getUTCMonth() &&
      today.getUTCDate() < birthDate.getUTCDate())
  ) {
    age--;
  }
  if (age < 1 || age > 120) {
    throw new HttpsError('invalid-argument', 'Fødselsdatoen er uden for det tilladte interval');
  }
  const userProfile: Partial<UserProfile> = {
    ...data,
    age,
    email: user.email!,
  };

  await usersCollection
    .doc(user.uid)
    .create(userProfile)
    .catch(async () => {
      await getAuth()
        .deleteUser(user.uid)
        .catch(() => {
          throw new HttpsError(
            'aborted',
            'Opretning af konto fejlede. Venligst kontakt kundeservice',
          );
        });
      throw new HttpsError('aborted', 'Opretning af konto fejlede. Venligst kontakt kundeservice');
    });

  res.json(userProfile);
});

export const getUserProfile = createAuthEndpoint(async (req, res, user) => {
  const userProfile = await getUser(user.uid);
  res.json(<UserProfile>{
    ...userProfile,
    email: user.email,
  });
});

export const updateDetails = createAuthEndpoint(async (req, res, user) => {
  const data = req.body as Partial<UserProfile>;
  const emailChanged = data.email !== user.email;

  const dateOfBirth = data.dateOfBirth;
  let age: number | undefined;
  if (dateOfBirth !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      throw new HttpsError('invalid-argument', 'Fødselsdatoen er ugyldig');
    }
    const birthDate = new Date(`${dateOfBirth}T00:00:00Z`);
    if (Number.isNaN(birthDate.getTime())) {
      throw new HttpsError('invalid-argument', 'Fødselsdatoen er ugyldig');
    }
    const today = new Date();
    age = today.getUTCFullYear() - birthDate.getUTCFullYear();
    if (
      today.getUTCMonth() < birthDate.getUTCMonth() ||
      (today.getUTCMonth() === birthDate.getUTCMonth() &&
        today.getUTCDate() < birthDate.getUTCDate())
    ) {
      age--;
    }
    if (age < 1 || age > 120) {
      throw new HttpsError('invalid-argument', 'Fødselsdatoen er uden for det tilladte interval');
    }
  }

  if (emailChanged) {
    await getAuth()
      .updateUser(user.uid, {
        email: data.email,
      })
      .catch(() => {
        throw new HttpsError('internal', 'Dine oplysninger kunne ikke opdateres');
      });
  }

  const userProfileUpdate: Partial<UserProfile> = {
    firstName: data.firstName,
    lastName: data.lastName,
    age,
    dateOfBirth,
    email: data.email,
    phoneNumber: data.phoneNumber,
    address: data.address,
  };

  const definedProfileChanges = Object.fromEntries(
    Object.entries(userProfileUpdate).filter(([, value]) => value !== undefined),
  ) as Partial<UserProfile>;

  const hasProfileChanges = Object.keys(definedProfileChanges).length > 0;

  if (hasProfileChanges) {
    const userProfileDoc = await usersCollection.doc(user.uid).get();

    if (!userProfileDoc.exists) {
      throw new HttpsError('not-found', 'Dine oplysninger kunne ikke opdateres');
    }

    await userProfileDoc.ref.update(definedProfileChanges).catch(() => {
      throw new HttpsError('internal', 'Dine oplysninger kunne ikke opdateres');
    });
  }

  const refreshedUserProfileDoc = await usersCollection.doc(user.uid).get();
  const refreshedProfile =
    (refreshedUserProfileDoc.data() as Partial<UserProfile> | undefined) ?? {};

  res.json({
    uid: user.uid,
    firstName: refreshedProfile.firstName ?? data.firstName ?? '',
    lastName: refreshedProfile.lastName ?? data.lastName ?? '',
    age: refreshedProfile.age ?? data.age ?? 0,
    dateOfBirth: refreshedProfile.dateOfBirth ?? dateOfBirth ?? '',
    email: refreshedProfile.email ?? data.email ?? user.email ?? '',
    phoneNumber: refreshedProfile.phoneNumber ?? data.phoneNumber ?? '',
    address: refreshedProfile.address ?? data.address ?? { city: '', postalCode: 0, street: '' },
  });
});
