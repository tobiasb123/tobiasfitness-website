import {
  CreateUploadIntentInput,
  CreateUploadIntentReturn,
  DocumentFile,
  FileType,
  FinalizeUploadInput,
} from '@models/storage';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getDownloadURL, getStorage } from 'firebase-admin/storage';
import { HttpsError } from 'firebase-functions/https';
import moment from 'moment-timezone';
import { RECIPE_CATEGORIES } from '../../../../models/storage/interfaces/recipe.interface';
import { createAdminEndpoint, createAuthEndpoint, createPublicEndpoint } from '../../shared/http';
import { getUser } from '../auth/common/auth.common';
import { commonNormalizeExercise } from './common/exercise.common';
import { commonGetFileNameFromPath, commonGetFileTypePath } from './common/storage-path.common';
import { commonNormalizeFileName, commonValidateIntentContentType } from './common/storage.common';
import { UploadIntentDocument } from './interfaces/upload-intent-document.interface';

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25 MB
const UPLOAD_INTENT_EXPIRY_MINUTES = 15;

const firestore = getFirestore();
const recipeCollection = firestore.collection('recipes');
const reviewCollection = firestore.collection('reviews');
const heroImageCollection = firestore.collection('hero-images');
const exerciseCollection = firestore.collection('exercise-library');
const siteImageCollection = firestore.collection('site-images');
const SITE_IMAGE_SLOTS = ['services', 'about'];
const storage = getStorage();
const bucket = storage.bucket();
const uploadIntentCollection = firestore.collection('storage-upload-intents');

interface RecipeReceivers {
  uid: string;
  recipeUids?: string[];
}

function normalizeRecipeReceivers(
  uid: string | undefined,
  uids: string[] | undefined,
): RecipeReceivers | undefined {
  const requested = Array.isArray(uids) ? uids : uid ? [uid] : [];
  const cleaned = [
    ...new Set(
      requested.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean),
    ),
  ];

  if (!cleaned.length) {
    return undefined;
  }

  if (cleaned.includes('all')) {
    return { uid: 'all' };
  }

  return { uid: cleaned[0], recipeUids: cleaned };
}

async function validateRecipeReceivers(receivers: RecipeReceivers): Promise<void> {
  const uids = receivers.recipeUids ?? (receivers.uid === 'all' ? [] : [receivers.uid]);

  await Promise.all(
    uids.map((receiverUid) =>
      getUser(receiverUid).catch(() => {
        throw new HttpsError('invalid-argument', 'Brugeren blev ikke fundet');
      }),
    ),
  );
}

export const createUploadIntent = createAuthEndpoint(async (req, res, user) => {
  const input = req.body as CreateUploadIntentInput;
  const userProfile = await getUser(user.uid);

  if (
    (input.fileType === 'recipe' ||
      input.fileType === 'service' ||
      input.fileType === 'hero' ||
      input.fileType === 'exercise' ||
      input.fileType === 'site') &&
    !userProfile.admin
  ) {
    throw new HttpsError('permission-denied', 'Kun administratorer kan uploade denne fil');
  }

  const normalizedFileName = commonNormalizeFileName(input.fileName);
  const normalizedContentType = commonValidateIntentContentType(input.contentType);

  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    throw new HttpsError('invalid-argument', 'Filstørrelse er ugyldig');
  }

  if (input.sizeBytes > MAX_FILE_SIZE) {
    throw new HttpsError('invalid-argument', 'Filen er for stor');
  }

  const uploadIntentRef = uploadIntentCollection.doc();
  const fileRootPath = commonGetFileTypePath(input.fileType);
  const targetFileId = input.fileId?.trim();
  const recipeReceivers =
    input.fileType === 'recipe' ? normalizeRecipeReceivers(input.uid, input.recipeUids) : undefined;

  if (input.fileType === 'service') {
    if (!targetFileId) {
      throw new HttpsError('invalid-argument', 'Ydelsens id er påkrævet');
    }

    if (targetFileId.includes('/')) {
      throw new HttpsError('invalid-argument', 'Ydelsens id er ugyldigt');
    }
  }

  if (input.fileType === 'site' && !SITE_IMAGE_SLOTS.includes(targetFileId ?? '')) {
    throw new HttpsError('invalid-argument', 'Billedpladsen er ugyldig');
  }

  if (recipeReceivers) {
    await validateRecipeReceivers(recipeReceivers);
  }

  if ((input.fileType === 'recipe' || input.fileType === 'exercise') && targetFileId) {
    const existingRecipe = await getFileInfoFromFirestoreById(targetFileId, input.fileType);

    if (!existingRecipe) {
      throw new HttpsError(
        'not-found',
        input.fileType === 'exercise' ? 'Øvelse blev ikke fundet' : 'Opskrift blev ikke fundet',
      );
    }
  }

  if (input.fileType === 'exercise') {
    if (!commonNormalizeExercise(input.exercise)) {
      throw new HttpsError('invalid-argument', 'Øvelsens oplysninger er påkrævet');
    }
  }

  const storagePath = `${fileRootPath}/pending/${uploadIntentRef.id}/${normalizedFileName}`;
  const expiresAtDate = new Date(Date.now() + UPLOAD_INTENT_EXPIRY_MINUTES * 60 * 1000);

  const uploadIntentData: UploadIntentDocument = {
    uid: user.uid,
    status: 'pending',
    fileName: normalizedFileName,
    fileType: input.fileType,
    folderPath: fileRootPath,
    ...(normalizedContentType ? { contentType: normalizedContentType } : {}),
    sizeBytes: input.sizeBytes,
    maxSizeBytes: MAX_FILE_SIZE,
    storagePath,
    createdAt: Timestamp.now(),
    expiresAt: Timestamp.fromDate(expiresAtDate),
  };

  if (targetFileId) {
    uploadIntentData.fileId = targetFileId;
  }

  if (recipeReceivers) {
    uploadIntentData.recipeUid = recipeReceivers.uid;

    if (recipeReceivers.recipeUids) {
      uploadIntentData.recipeUids = recipeReceivers.recipeUids;
    }
  }

  if (input.recipe) {
    uploadIntentData.recipe = normalizeRecipe(input.recipe);
  }

  if (input.exercise) {
    uploadIntentData.exercise = commonNormalizeExercise(input.exercise);
  }

  if (input.review) {
    uploadIntentData.review = input.review;
  }

  await uploadIntentRef.set(uploadIntentData);

  res.json(<CreateUploadIntentReturn>{
    uploadIntentId: uploadIntentRef.id,
    storagePath,
    maxSizeBytes: MAX_FILE_SIZE,
    expiresAt: expiresAtDate.toISOString(),
  });
});

export const finalizeUpload = createAuthEndpoint(async (req, res, user) => {
  const input = req.body as FinalizeUploadInput;

  if (!input.uploadIntentId) {
    throw new HttpsError('invalid-argument', 'Upload sessionen er ugyldig');
  }

  const uploadIntentRef = uploadIntentCollection.doc(input.uploadIntentId);
  const uploadIntentSnapshot = await uploadIntentRef.get();

  if (!uploadIntentSnapshot.exists) {
    throw new HttpsError('not-found', 'Upload sessionen blev ikke fundet');
  }

  const uploadIntent = uploadIntentSnapshot.data() as UploadIntentDocument;

  if (uploadIntent.uid !== user.uid) {
    throw new HttpsError('permission-denied', 'Du har ikke tilladelse til denne upload session');
  }

  if (uploadIntent.status === 'finalized') {
    const finalizedFile = await getFileInfoFromFirestoreById(
      uploadIntent.finalizedFileId ?? input.uploadIntentId,
      uploadIntent.fileType,
    );

    if (!finalizedFile) {
      throw new HttpsError('not-found', 'Den færdiggjorte fil blev ikke fundet');
    }

    res.json(finalizedFile);
  } else {
    const expiresAtMillis = uploadIntent.expiresAt.toMillis();

    if (Date.now() > expiresAtMillis) {
      throw new HttpsError('deadline-exceeded', 'Upload sessionen er udløbet - start en ny upload');
    }

    const sourceFile = bucket.file(uploadIntent.storagePath);
    const sourceFileExists = await sourceFile.exists();

    if (!sourceFileExists[0]) {
      throw new HttpsError('not-found', 'Den uploadede fil blev ikke fundet');
    }

    const targetFileId = uploadIntent.fileId ?? input.uploadIntentId;
    const existingFile = uploadIntent.fileId
      ? await getFileInfoFromFirestoreById(uploadIntent.fileId, uploadIntent.fileType)
      : null;

    if (
      uploadIntent.fileId &&
      !existingFile &&
      uploadIntent.fileType !== 'service' &&
      uploadIntent.fileType !== 'site'
    ) {
      throw new HttpsError('not-found', 'Opskrift blev ikke fundet');
    }

    const fileRootPath = commonGetFileTypePath(uploadIntent.fileType);
    const canonicalFilePath = `${fileRootPath}/${targetFileId}/${uploadIntent.fileName}`;
    let activeFile = sourceFile;

    if (canonicalFilePath !== uploadIntent.storagePath) {
      const canonicalFile = bucket.file(canonicalFilePath);
      const canonicalFileExists = await canonicalFile.exists();

      if (canonicalFileExists[0] && canonicalFilePath !== existingFile?.filePath) {
        throw new HttpsError('already-exists', 'En fil med dette navn findes allerede');
      }

      if (canonicalFileExists[0] && canonicalFilePath === existingFile?.filePath) {
        await canonicalFile.delete();
      }

      await sourceFile.move(canonicalFilePath);
      activeFile = canonicalFile;
    }

    const storageMetadata = (await activeFile.getMetadata())[0];
    const uploadedSizeBytes = Number(storageMetadata.size || 0);

    if (!Number.isFinite(uploadedSizeBytes) || uploadedSizeBytes <= 0) {
      throw new HttpsError('invalid-argument', 'Den uploadede fil er ugyldig');
    }

    if (uploadedSizeBytes !== uploadIntent.sizeBytes) {
      throw new HttpsError('invalid-argument', 'Filstørrelse stemmer ikke overens');
    }

    if (uploadedSizeBytes > uploadIntent.maxSizeBytes) {
      throw new HttpsError('invalid-argument', 'Filen er for stor');
    }

    const uploadedContentType = storageMetadata.contentType?.toLowerCase();

    if (!uploadedContentType || !uploadedContentType.startsWith('image/')) {
      throw new HttpsError('invalid-argument', 'Filen skal være et billede');
    }

    const fileUrl = await getDownloadURL(activeFile);
    const timeCreated =
      existingFile?.timeCreated ??
      moment(storageMetadata.timeCreated).tz('Europe/Copenhagen').toString();
    const normalizedRecipe = normalizeRecipe(uploadIntent.recipe ?? existingFile?.recipe);
    const normalizedReview = uploadIntent.review ?? existingFile?.review;
    const normalizedExercise = commonNormalizeExercise(
      uploadIntent.exercise ?? existingFile?.exercise,
    );
    const fileData: Omit<DocumentFile, 'id' | 'fileType' | 'fileName' | 'folderPath'> = {
      filePath: activeFile.name,
      fileUrl,
      uid:
        uploadIntent.fileType === 'recipe'
          ? (uploadIntent.recipeUid ?? existingFile?.uid ?? 'all')
          : (existingFile?.uid ?? user.uid),
      ...(uploadIntent.fileType === 'recipe'
        ? uploadIntent.recipeUid
          ? uploadIntent.recipeUids
            ? { recipeUids: uploadIntent.recipeUids }
            : {}
          : existingFile?.recipeUids
            ? { recipeUids: existingFile.recipeUids }
            : {}
        : {}),
      timeCreated,
      ...(normalizedRecipe ? { recipe: normalizedRecipe } : {}),
      ...(normalizedReview ? { review: normalizedReview } : {}),
      ...(normalizedExercise ? { exercise: normalizedExercise } : {}),
      ...(uploadIntent.fileType === 'hero'
        ? { order: existingFile?.order ?? (await getNextHeroImageOrder()) }
        : {}),
    };

    const collectionPath = commonGetFileTypePath(uploadIntent.fileType);
    await firestore.collection(collectionPath).doc(targetFileId).set(fileData);

    if (existingFile?.filePath && existingFile.filePath !== activeFile.name) {
      await bucket.file(existingFile.filePath).delete({ ignoreNotFound: true });
    }

    const fileName = commonGetFileNameFromPath(fileData.filePath, uploadIntent.fileType);
    const folderPath = commonGetFileTypePath(uploadIntent.fileType);

    const file: DocumentFile = {
      ...fileData,
      id: targetFileId,
      fileType: uploadIntent.fileType,
      fileName,
      folderPath,
    };

    await uploadIntentRef.set(
      {
        status: 'finalized',
        finalizedAt: Timestamp.now(),
        finalizedFileId: file.id,
        finalStoragePath: file.filePath,
      },
      {
        merge: true,
      },
    );

    res.json(file);
  }
});

export const getRecipes = createAuthEndpoint(async (req, res) => {
  const recipes = await recipeCollection.get().then((recipeSnap) => {
    const recipes: DocumentFile[] = [];

    for (const recipeDoc of recipeSnap.docs) {
      const recipe = recipeDoc.data() as DocumentFile;

      recipes.push({
        ...recipe,
        id: recipeDoc.id,
        recipe: normalizeRecipe(recipe.recipe),
      });
    }

    return recipes;
  });

  res.json(recipes);
});

export const getMyRecipeNote = createAuthEndpoint(async (req, res, user) => {
  const recipeId = getRecipeNoteId(req.body);
  const recipeDoc = await recipeCollection.doc(recipeId).get();

  if (!recipeDoc.exists || !userCanAccessRecipe(recipeDoc.data() as DocumentFile, user.uid)) {
    throw new HttpsError('permission-denied', 'Du har ikke adgang til denne opskrift');
  }

  const noteDoc = await firestore
    .collection('users')
    .doc(user.uid)
    .collection('recipe-notes')
    .doc(recipeId)
    .get();

  res.json({ note: noteDoc.exists ? String(noteDoc.data()?.note ?? '') : '' });
});

export const saveMyRecipeNote = createAuthEndpoint(async (req, res, user) => {
  const input = req.body as { recipeId?: unknown; note?: unknown };
  const recipeId = getRecipeNoteId(input);
  const recipeDoc = await recipeCollection.doc(recipeId).get();

  if (!recipeDoc.exists || !userCanAccessRecipe(recipeDoc.data() as DocumentFile, user.uid)) {
    throw new HttpsError('permission-denied', 'Du har ikke adgang til denne opskrift');
  }

  if (typeof input.note !== 'string' || input.note.length > 5000) {
    throw new HttpsError('invalid-argument', 'Noten må højst være 5000 tegn');
  }

  const note = input.note.trim();
  const noteRef = firestore.collection('users').doc(user.uid).collection('recipe-notes').doc(recipeId);

  if (note) {
    await noteRef.set({ note, updatedAt: Timestamp.now() });
  } else {
    await noteRef.delete();
  }

  res.json({ saved: true });
});

export const editRecipe = createAdminEndpoint(async (req, res) => {
  const data = req.body as DocumentFile;
  const recipeDoc = await recipeCollection.doc(data.id).get();
  const receivers = normalizeRecipeReceivers(data.uid, data.recipeUids);

  if (!receivers) {
    throw new HttpsError('invalid-argument', 'Modtageren er påkrævet');
  }

  await validateRecipeReceivers(receivers);

  if (!recipeDoc.exists) {
    throw new HttpsError('not-found', 'Opskrift findes ikke');
  }

  const recipe = normalizeRecipe(data.recipe);

  await recipeDoc.ref
    .update({
      uid: receivers.uid,
      recipeUids: receivers.recipeUids ?? FieldValue.delete(),
      recipe,
    })
    .catch(() => {
      throw new HttpsError('internal', 'Opskrift blev ikke ændret');
    });

  res.json({ recipe });
});

export const deleteRecipe = createAdminEndpoint(async (req, res) => {
  const requestBody = req.body as unknown;
  const rawId =
    typeof requestBody === 'string'
      ? requestBody
      : typeof requestBody === 'object' && requestBody && 'id' in requestBody
        ? String((requestBody as { id?: unknown }).id ?? '')
        : '';

  const id = rawId.trim();

  if (!id) {
    throw new HttpsError('invalid-argument', 'Opskrift id er påkrævet');
  }

  const recipeDoc = await recipeCollection.doc(id).get();

  if (!recipeDoc.exists) {
    throw new HttpsError('not-found', 'Opskrift findes ikke');
  }

  const recipe = recipeDoc.data() as DocumentFile;
  const filePath = typeof recipe.filePath === 'string' ? recipe.filePath.trim() : '';

  if (filePath) {
    const file = bucket.file(filePath);
    const [fileExists] = await file.exists();

    if (fileExists) {
      await file.delete().catch((error) => {
        console.log('Could not delete file from storage', error);
      });
    }
  }

  await recipeDoc.ref.delete().catch(() => {
    throw new HttpsError('internal', 'Opskrift kunne ikke slettes');
  });

  res.json({ deleted: true, id });
});

export const getExercises = createAdminEndpoint(async (req, res) => {
  const snapshot = await exerciseCollection.get();
  const exercises = snapshot.docs.map((exerciseDoc) => {
    const data = exerciseDoc.data() as DocumentFile;

    return {
      ...data,
      id: exerciseDoc.id,
      fileType: 'exercise',
      fileName: commonGetFileNameFromPath(data.filePath, 'exercise'),
      folderPath: 'exercise-library',
    } as DocumentFile;
  });

  res.json(exercises);
});

export const editExercise = createAdminEndpoint(async (req, res) => {
  const data = req.body as DocumentFile;
  const exercise = commonNormalizeExercise(data.exercise);

  if (!data.id || !exercise) {
    throw new HttpsError('invalid-argument', 'Øvelsens oplysninger er påkrævet');
  }

  const exerciseDoc = await exerciseCollection.doc(data.id).get();

  if (!exerciseDoc.exists) {
    throw new HttpsError('not-found', 'Øvelse blev ikke fundet');
  }

  await exerciseDoc.ref.update({ exercise });

  res.json();
});

export const deleteExercise = createAdminEndpoint(async (req, res) => {
  const id = String((req.body as { id?: unknown } | undefined)?.id ?? '').trim();

  if (!id || id.includes('/')) {
    throw new HttpsError('invalid-argument', 'Øvelsens id er påkrævet');
  }

  const exerciseDoc = await exerciseCollection.doc(id).get();

  if (!exerciseDoc.exists) {
    throw new HttpsError('not-found', 'Øvelse blev ikke fundet');
  }

  const exercise = exerciseDoc.data() as DocumentFile;
  const filePath = String(exercise.filePath ?? '').trim();

  // Programs hold a copy of the image url, so keep the file while a program still uses it
  const programsSnapshot = await firestore.collection('training-programs').get();
  const imageInUse = programsSnapshot.docs.some((programDoc) =>
    ((programDoc.data().exercises ?? []) as { imageUrl?: string }[]).some(
      (programExercise) => programExercise.imageUrl === exercise.fileUrl,
    ),
  );

  if (filePath && !imageInUse) {
    await bucket.file(filePath).delete({ ignoreNotFound: true });
  }

  await exerciseDoc.ref.delete();

  res.json({ deleted: true, id });
});

export const getReviews = createPublicEndpoint(async (req, res) => {
  const reviews = await reviewCollection.get().then((reviewSnap) => {
    const reviews: DocumentFile[] = [];

    for (const reviewDoc of reviewSnap.docs) {
      const review = reviewDoc.data() as DocumentFile;

      reviews.push({
        ...review,
        id: reviewDoc.id,
      });
    }

    return reviews;
  });

  res.json(reviews);
});

export const createReview = createAdminEndpoint(async (req, res) => {
  const input = req.body as { uid?: unknown; rating?: unknown; text?: unknown } | null;
  const uid = typeof input?.uid === 'string' ? input.uid.trim() : '';
  const text = typeof input?.text === 'string' ? input.text.trim() : '';
  const rating = input?.rating;

  if (
    !uid || uid.includes('/') || !text ||
    typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5
  ) {
    throw new HttpsError('invalid-argument', 'Anmeldelsens oplysninger er ugyldige');
  }

  const profile = await getUser(uid);
  const firstName = typeof profile.firstName === 'string' ? profile.firstName.trim() : '';
  const lastName = typeof profile.lastName === 'string' ? profile.lastName.trim() : '';
  const age = profile.age;
  if (!firstName || !lastName || typeof age !== 'number' || !Number.isInteger(age) || age < 0 || age > 120) {
    throw new HttpsError('invalid-argument', 'Klientens profil skal have et navn og en gyldig alder');
  }

  const reviewRef = reviewCollection.doc();
  const review: DocumentFile = {
    id: reviewRef.id,
    uid,
    filePath: '',
    fileType: 'review',
    fileName: '',
    folderPath: '',
    fileUrl: '',
    timeCreated: moment().tz('Europe/Copenhagen').toString(),
    review: { fullName: `${firstName} ${lastName}`, age, rating, text },
  };
  await reviewRef.set(review);
  res.json(review);
});

export const deleteReview = createAdminEndpoint(async (req, res) => {
  const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';

  if (!id || id.includes('/')) {
    throw new HttpsError('invalid-argument', 'Anmeldelsens id er ugyldigt');
  }

  const reviewDoc = await reviewCollection.doc(id).get();
  if (!reviewDoc.exists) {
    throw new HttpsError('not-found', 'Anmeldelsen blev ikke fundet');
  }

  const filePath = String((reviewDoc.data() as DocumentFile).filePath ?? '').trim();
  if (filePath) {
    await bucket.file(filePath).delete({ ignoreNotFound: true });
  }
  await reviewDoc.ref.delete();
  res.json({ deleted: true, id });
});

export const getHeroImages = createPublicEndpoint(async (req, res) => {
  const snapshot = await heroImageCollection.get();
  const heroImages = snapshot.docs.map(
    (heroDoc) => ({ ...(heroDoc.data() as DocumentFile), id: heroDoc.id }) as DocumentFile,
  );

  res.json(sortHeroImages(heroImages));
});

export const getSiteImages = createPublicEndpoint(async (req, res) => {
  const snapshot = await siteImageCollection.get();
  const siteImages = snapshot.docs.map(
    (siteDoc) => ({ ...(siteDoc.data() as DocumentFile), id: siteDoc.id }) as DocumentFile,
  );

  res.json(siteImages);
});

export const deleteSiteImage = createAdminEndpoint(async (req, res) => {
  const id = String((req.body as { id?: unknown } | undefined)?.id ?? '').trim();

  if (!SITE_IMAGE_SLOTS.includes(id)) {
    throw new HttpsError('invalid-argument', 'Billedpladsen er ugyldig');
  }

  const siteDoc = await siteImageCollection.doc(id).get();

  if (!siteDoc.exists) {
    throw new HttpsError('not-found', 'Billedet findes ikke');
  }

  const filePath = String((siteDoc.data() as DocumentFile).filePath ?? '').trim();

  if (filePath) {
    await bucket.file(filePath).delete({ ignoreNotFound: true });
  }

  await siteDoc.ref.delete();

  res.json({ deleted: true, id });
});

export const deleteHeroImage = createAdminEndpoint(async (req, res) => {
  const id = String((req.body as { id?: unknown } | undefined)?.id ?? '').trim();

  if (!id || id.includes('/')) {
    throw new HttpsError('invalid-argument', 'Billedets id er påkrævet');
  }

  const heroDoc = await heroImageCollection.doc(id).get();

  if (!heroDoc.exists) {
    throw new HttpsError('not-found', 'Billedet findes ikke');
  }

  const filePath = String((heroDoc.data() as DocumentFile).filePath ?? '').trim();

  if (filePath) {
    await bucket.file(filePath).delete({ ignoreNotFound: true });
  }

  await heroDoc.ref.delete();

  res.json({ deleted: true, id });
});

export const reorderHeroImages = createAdminEndpoint(async (req, res) => {
  const ids = (req.body as { ids?: unknown } | undefined)?.ids;

  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !id.trim())) {
    throw new HttpsError('invalid-argument', 'Rækkefølgen er ugyldig');
  }

  const snapshot = await heroImageCollection.get();
  const existingIds = new Set(snapshot.docs.map((heroDoc) => heroDoc.id));

  if (new Set(ids).size !== ids.length || ids.some((id: string) => !existingIds.has(id))) {
    throw new HttpsError('invalid-argument', 'Rækkefølgen er ugyldig');
  }

  const batch = firestore.batch();
  (ids as string[]).forEach((id, index) => {
    batch.update(heroImageCollection.doc(id), { order: index });
  });
  await batch.commit();

  res.json({ updated: true });
});

const sortHeroImages = (heroImages: DocumentFile[]): DocumentFile[] =>
  [...heroImages].sort((a, b) => {
    const orderA = a.order ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.order ?? Number.MAX_SAFE_INTEGER;

    if (orderA !== orderB) {
      return orderA - orderB;
    }

    return String(a.timeCreated).localeCompare(String(b.timeCreated));
  });

const getNextHeroImageOrder = async (): Promise<number> => {
  const snapshot = await heroImageCollection.get();
  const orders = snapshot.docs.map((heroDoc) => (heroDoc.data() as DocumentFile).order ?? -1);

  return orders.length ? Math.max(...orders) + 1 : 0;
};

const getFileInfoFromFirestoreById = async (
  fileId: string,
  fileType: FileType,
): Promise<DocumentFile> => {
  const collectionPath = commonGetFileTypePath(fileType);
  const docSnapshot = await firestore.collection(collectionPath).doc(fileId).get();

  if (!docSnapshot.exists) {
    return null;
  }

  const data = docSnapshot.data() as DocumentFile;
  const fileName = commonGetFileNameFromPath(data.filePath, fileType);
  const folderPath = commonGetFileTypePath(fileType);

  return <DocumentFile>{
    ...data,
    id: docSnapshot.id,
    fileType,
    fileName,
    folderPath,
    recipe: normalizeRecipe(data.recipe),
  };
};

const normalizeRecipe = (recipe: DocumentFile['recipe']): DocumentFile['recipe'] => {
  if (!recipe) {
    return undefined;
  }

  if (
    recipe.category !== undefined &&
    !RECIPE_CATEGORIES.some((category) => category.value === recipe.category)
  ) {
    throw new HttpsError('invalid-argument', 'Opskriftens kategori er ugyldig');
  }

  const receiverCategories = normalizeReceiverCategories(recipe.receiverCategories);
  const title = String(recipe.title ?? '').trim();
  const note = typeof recipe.note === 'string' ? recipe.note.trim() : '';

  if (note.length > 5000) {
    throw new HttpsError('invalid-argument', 'Noten må højst være 5000 tegn');
  }

  const ingredientGroups = normalizeIngredientGroups(recipe.ingredientGroups);
  const instructionSections = normalizeInstructionSections(recipe.instructionSections);
  const storageNotes = normalizeStorageNotes(recipe.storageNotes);
  const nutritionPerServing = normalizeNutritionRows(recipe.nutritionPerServing);

  const flattenedIngredients = ingredientGroups.flatMap((group) => group.items);
  const flattenedInstructions = instructionSections
    .flatMap((section) => section.steps)
    .map((step) => step.description || step.title)
    .filter((step) => step.length > 0);

  const ingredients =
    flattenedIngredients.length > 0
      ? flattenedIngredients
      : normalizeStringArray(recipe.ingredients);
  const instructions =
    flattenedInstructions.length > 0
      ? flattenedInstructions
      : normalizeStringArray(recipe.instructions);

  const macros = normalizeMacros(recipe.macros, nutritionPerServing);

  return {
    title,
    ...(note ? { note } : {}),
    ...(recipe.category ? { category: recipe.category } : {}),
    ...(receiverCategories ? { receiverCategories } : {}),
    ingredients,
    instructions,
    macros,
    servings: normalizeNullableNumber(recipe.servings),
    prepTimeMinutes: normalizeNullableNumber(recipe.prepTimeMinutes),
    cookTimeMinutes: normalizeNullableNumber(recipe.cookTimeMinutes),
    totalTimeMinutes: normalizeNullableNumber(recipe.totalTimeMinutes),
    ingredientGroups,
    instructionSections,
    storageNotes,
    nutritionPerServing,
  };
};

function normalizeReceiverCategories(
  value: unknown,
): NonNullable<DocumentFile['recipe']>['receiverCategories'] {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpsError('invalid-argument', 'Opskriftens kategorier er ugyldige');
  }

  const entries = Object.entries(value as Record<string, unknown>);

  for (const [, category] of entries) {
    if (!RECIPE_CATEGORIES.some((item) => item.value === category)) {
      throw new HttpsError('invalid-argument', 'Opskriftens kategori er ugyldig');
    }
  }

  return entries.length
    ? (Object.fromEntries(entries) as NonNullable<DocumentFile['recipe']>['receiverCategories'])
    : undefined;
}

function getRecipeNoteId(body: unknown): string {
  const recipeId =
    typeof body === 'object' && body !== null && 'recipeId' in body
      ? (body as { recipeId?: unknown }).recipeId
      : undefined;

  if (typeof recipeId !== 'string' || !recipeId.trim() || recipeId.includes('/')) {
    throw new HttpsError('invalid-argument', 'Opskriftens id er ugyldigt');
  }

  return recipeId.trim();
}

function userCanAccessRecipe(recipe: DocumentFile, uid: string): boolean {
  return recipe.uid === 'all' || recipe.uid === uid || recipe.recipeUids?.includes(uid) === true;
}

const normalizeIngredientGroups = (
  groups: DocumentFile['recipe'] extends { ingredientGroups?: infer T } ? T : never,
) => {
  const sourceGroups = Array.isArray(groups) ? (groups as unknown[]) : [];

  const normalizedGroups = sourceGroups
    .filter(
      (group): group is Record<string, unknown> => typeof group === 'object' && group !== null,
    )
    .map((group) => ({
      title: String(group.title ?? '').trim() || 'Ingredienser',
      items: normalizeStringArray(group.items),
    }))
    .filter((group) => group.items.length > 0);

  return normalizedGroups;
};

const normalizeInstructionSections = (
  sections: DocumentFile['recipe'] extends { instructionSections?: infer T } ? T : never,
) => {
  const sourceSections = Array.isArray(sections) ? (sections as unknown[]) : [];

  const normalizedSections = sourceSections
    .filter(
      (section): section is Record<string, unknown> =>
        typeof section === 'object' && section !== null,
    )
    .map((section) => ({
      title: String(section.title ?? '').trim() || 'Fremgangsmåde',
      steps: normalizeInstructionSteps(section.steps),
    }))
    .filter((section) => section.steps.length > 0);

  return normalizedSections;
};

const normalizeInstructionSteps = (value: unknown): { title: string; description: string }[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((step) => {
      if (typeof step === 'string') {
        return {
          title: '',
          description: step.trim(),
        };
      }

      if (typeof step === 'object' && step !== null) {
        const stepRecord = step as Record<string, unknown>;

        return {
          title: String(stepRecord.title ?? '').trim(),
          description: String(stepRecord.description ?? '').trim(),
        };
      }

      return {
        title: '',
        description: '',
      };
    })
    .filter((step) => step.title.length > 0 || step.description.length > 0);
};

const normalizeStorageNotes = (value: unknown): { title: string; description: string }[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((note) => {
      if (typeof note === 'string') {
        return {
          title: '',
          description: note.trim(),
        };
      }

      if (typeof note === 'object' && note !== null) {
        const noteRecord = note as Record<string, unknown>;

        return {
          title: String(noteRecord.title ?? '').trim(),
          description: String(noteRecord.description ?? '').trim(),
        };
      }

      return {
        title: '',
        description: '',
      };
    })
    .filter((note) => note.title.length > 0 || note.description.length > 0);
};

const normalizeNutritionRows = (
  rows: DocumentFile['recipe'] extends { nutritionPerServing?: infer T } ? T : never,
) => {
  if (!Array.isArray(rows)) {
    return [];
  }

  return (rows as unknown[])
    .filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
    .map((row) => ({
      name: String(row.name ?? '').trim(),
      value: String(row.value ?? '').trim(),
      unit: String(row.unit ?? '').trim(),
    }))
    .filter((row) => row.name && row.value);
};

const normalizeStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
};

const normalizeMacros = (
  macros: unknown,
  nutritionRows: { name: string; value: string }[],
): string[] => {
  const macroValues = normalizeStringArray(macros);

  if (macroValues.length === 4) {
    return macroValues;
  }

  const normalizedRows = new Map(
    nutritionRows.map((row) => [row.name.trim().toLowerCase(), row.value.trim()]),
  );

  return [
    macroValues[0] || normalizedRows.get('kalorier') || '',
    macroValues[1] || normalizedRows.get('protein') || '',
    macroValues[2] || normalizedRows.get('kulhydrat') || normalizedRows.get('kulhydrater') || '',
    macroValues[3] || normalizedRows.get('fedt') || '',
  ];
};

const normalizeNullableNumber = (value: unknown): number | null | undefined => {
  if (value === null) {
    return null;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  return undefined;
};
