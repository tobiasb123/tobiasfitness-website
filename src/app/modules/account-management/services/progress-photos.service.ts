import { inject, Injectable, signal } from '@angular/core';
import {
  deleteObject,
  FirebaseStorage,
  getBytes,
  getStorage,
  ref,
  uploadBytes,
} from 'firebase/storage';
import { FIREBASE_APP } from '../../firebase/tokens/firebase-app.token';

export interface ProgressCategory {
  id: string;
  name: string;
}

export interface ProgressPhoto {
  id: string;
  categoryId: string;
  takenAt: string;
  contentType: string;
}

export interface ProgressManifest {
  categories: ProgressCategory[];
  photos: ProgressPhoto[];
}

const PBKDF2_ITERATIONS = 310_000;
const IV_LENGTH = 12;
const SALT_LENGTH = 16;
const LOCKED_MESSAGE = 'Fremgangsbilleder er låst';

function createDefaultManifest(): ProgressManifest {
  return {
    categories: [
      { id: crypto.randomUUID(), name: 'Front' },
      { id: crypto.randomUUID(), name: 'Side' },
      { id: crypto.randomUUID(), name: 'Back' },
    ],
    photos: [],
  };
}

/**
 * Stores progress photos end-to-end encrypted. Everything (images, categories, metadata)
 * is encrypted in the browser with a key derived from a passphrase that never leaves the
 * device, so nobody else — including the site owner or admin tooling — can read it.
 */
@Injectable({ providedIn: 'root' })
export class ProgressPhotosService {
  readonly manifest = signal<ProgressManifest | null>(null);

  private readonly firebaseApp = inject(FIREBASE_APP);
  private storage: FirebaseStorage | null = null;
  private key: CryptoKey | null = null;
  private uid: string | null = null;

  async unlock(uid: string, passphrase: string): Promise<void> {
    const salt = await this.loadOrCreateSalt(uid);
    const key = await this.deriveKey(passphrase, salt);
    const manifestBytes = await this.tryGetBytes(this.path(uid, 'manifest.bin'));

    let manifest: ProgressManifest;
    if (manifestBytes) {
      manifest = await this.decryptJson<ProgressManifest>(key, manifestBytes);
    } else {
      manifest = createDefaultManifest();
      await this.upload(this.path(uid, 'manifest.bin'), await this.encryptJson(key, manifest));
    }

    this.uid = uid;
    this.key = key;
    this.manifest.set(manifest);
  }

  lock(): void {
    this.key = null;
    this.uid = null;
    this.manifest.set(null);
  }

  async addCategory(name: string): Promise<void> {
    const manifest = this.requireManifest();
    await this.saveManifest({
      ...manifest,
      categories: [...manifest.categories, { id: crypto.randomUUID(), name: name.trim() }],
    });
  }

  async renameCategory(categoryId: string, name: string): Promise<void> {
    const manifest = this.requireManifest();
    await this.saveManifest({
      ...manifest,
      categories: manifest.categories.map((category) =>
        category.id === categoryId ? { ...category, name: name.trim() } : category,
      ),
    });
  }

  async deleteCategory(categoryId: string): Promise<void> {
    const manifest = this.requireManifest();
    const removed = manifest.photos.filter((photo) => photo.categoryId === categoryId);

    await this.saveManifest({
      categories: manifest.categories.filter((category) => category.id !== categoryId),
      photos: manifest.photos.filter((photo) => photo.categoryId !== categoryId),
    });
    await Promise.all(removed.map((photo) => this.deleteBlob(photo.id)));
  }

  async addPhoto(categoryId: string, file: File, takenAt: string): Promise<void> {
    const key = this.requireKey();
    const photo: ProgressPhoto = {
      id: crypto.randomUUID(),
      categoryId,
      takenAt,
      contentType: file.type || 'image/jpeg',
    };

    await this.upload(
      this.path(this.requireUid(), `photos/${photo.id}.bin`),
      await this.encrypt(key, await file.arrayBuffer()),
    );
    try {
      const manifest = this.requireManifest();
      await this.saveManifest({ ...manifest, photos: [...manifest.photos, photo] });
    } catch (error) {
      await this.deleteBlob(photo.id).catch((): void => {});
      throw error;
    }
  }

  async deletePhoto(photoId: string): Promise<void> {
    const manifest = this.requireManifest();
    await this.saveManifest({
      ...manifest,
      photos: manifest.photos.filter((photo) => photo.id !== photoId),
    });
    await this.deleteBlob(photoId);
  }

  async loadPhotoUrl(photo: ProgressPhoto): Promise<string> {
    const bytes = await this.tryGetBytes(this.path(this.requireUid(), `photos/${photo.id}.bin`));
    if (!bytes) {
      throw new Error('Billedet blev ikke fundet');
    }
    const plain = await this.decrypt(this.requireKey(), bytes);
    return URL.createObjectURL(new Blob([plain], { type: photo.contentType }));
  }

  private async saveManifest(manifest: ProgressManifest): Promise<void> {
    await this.upload(
      this.path(this.requireUid(), 'manifest.bin'),
      await this.encryptJson(this.requireKey(), manifest),
    );
    this.manifest.set(manifest);
  }

  private async deleteBlob(photoId: string): Promise<void> {
    await deleteObject(
      ref(this.getStorage(), this.path(this.requireUid(), `photos/${photoId}.bin`)),
    );
  }

  private async loadOrCreateSalt(uid: string): Promise<Uint8Array> {
    const path = this.path(uid, 'salt.bin');
    const existing = await this.tryGetBytes(path);
    if (existing) {
      return new Uint8Array(existing);
    }
    const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
    await this.upload(path, salt.buffer as ArrayBuffer);
    return salt;
  }

  private async deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
    const material = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations: PBKDF2_ITERATIONS,
        hash: 'SHA-256',
      },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  }

  private async encrypt(key: CryptoKey, data: ArrayBuffer): Promise<ArrayBuffer> {
    const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
    const result = new Uint8Array(IV_LENGTH + cipher.byteLength);
    result.set(iv);
    result.set(new Uint8Array(cipher), IV_LENGTH);
    return result.buffer;
  }

  private async decrypt(key: CryptoKey, data: ArrayBuffer): Promise<ArrayBuffer> {
    const iv = new Uint8Array(data, 0, IV_LENGTH);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data.slice(IV_LENGTH));
  }

  private encryptJson(key: CryptoKey, value: unknown): Promise<ArrayBuffer> {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    return this.encrypt(key, bytes.buffer as ArrayBuffer);
  }

  private async decryptJson<T>(key: CryptoKey, data: ArrayBuffer): Promise<T> {
    try {
      return JSON.parse(new TextDecoder().decode(await this.decrypt(key, data))) as T;
    } catch {
      throw new Error('Forkert adgangskode');
    }
  }

  private async upload(path: string, data: ArrayBuffer): Promise<void> {
    await uploadBytes(ref(this.getStorage(), path), data, {
      contentType: 'application/octet-stream',
    });
  }

  private async tryGetBytes(path: string): Promise<ArrayBuffer | null> {
    try {
      return await getBytes(ref(this.getStorage(), path));
    } catch (error) {
      if ((error as { code?: string }).code === 'storage/object-not-found') {
        return null;
      }
      throw error;
    }
  }

  private path(uid: string, name: string): string {
    return `progress-photos/${uid}/${name}`;
  }

  private requireManifest(): ProgressManifest {
    const manifest = this.manifest();
    if (!manifest) {
      throw new Error(LOCKED_MESSAGE);
    }
    return manifest;
  }

  private requireKey(): CryptoKey {
    if (!this.key) {
      throw new Error(LOCKED_MESSAGE);
    }
    return this.key;
  }

  private requireUid(): string {
    if (!this.uid) {
      throw new Error(LOCKED_MESSAGE);
    }
    return this.uid;
  }

  private getStorage(): FirebaseStorage {
    this.storage ??= getStorage(this.firebaseApp);
    return this.storage;
  }
}
