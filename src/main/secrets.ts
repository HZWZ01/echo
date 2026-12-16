// Credential storage. Encrypted with the OS keychain via Electron's safeStorage
// (Keychain on macOS, DPAPI on Windows, libsecret/kwallet on Linux).
// Written atomically with 0600 permissions. If OS encryption is unavailable we
// refuse to persist credentials and keep them in memory for this run only.

import fs from 'node:fs';
import path from 'node:path';

export function canPersist(storage: {
  isEncryptionAvailable(): boolean;
  getSelectedStorageBackend(): string;
}, platform = process.platform) {
  if (!storage.isEncryptionAvailable()) return false;
  return platform !== 'linux' ||
    ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(storage.getSelectedStorageBackend());
}

export interface Cipher {
  available(): boolean;
  encrypt(s: string): Buffer;
  decrypt(b: Buffer): string;
}

export class SecretStore {
  private memory = new Map<string, string>();
  constructor(private dir: string, private cipher: Cipher) {
    fs.mkdirSync(dir, { recursive: true });
  }
  private file(name: string) {
    return path.join(this.dir, `${name}.bin`);
  }
  get persistent() {
    return this.cipher.available();
  }
  get(name: string): string | undefined {
    if (this.memory.has(name)) return this.memory.get(name);
    if (!this.cipher.available()) return undefined;
    try {
      const v = this.cipher.decrypt(fs.readFileSync(this.file(name)));
      this.memory.set(name, v);
      return v;
    } catch {
      return undefined;
    }
  }
  set(name: string, value: string) {
    this.memory.set(name, value);
    if (!this.cipher.available()) return;
    const f = this.file(name);
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, this.cipher.encrypt(value), { mode: 0o600 });
    fs.renameSync(tmp, f);
  }
  delete(name: string) {
    this.memory.delete(name);
    try {
      fs.unlinkSync(this.file(name));
    } catch {
      /* ignore */
    }
  }
}
