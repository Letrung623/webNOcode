import type { Secrets } from './ports';

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** AES-256-GCM. Ciphertext format: "v1:<iv b64>:<data b64>". */
export class AesGcmSecrets implements Secrets {
  constructor(private key: CryptoKey) {}

  static async fromRawBase64(raw: string) {
    const key = await crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
    return new AesGcmSecrets(key);
  }
  static generateRawBase64() { return b64(crypto.getRandomValues(new Uint8Array(32))); }

  async encrypt(plain: string) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, new TextEncoder().encode(plain)));
    return `v1:${b64(iv)}:${b64(data)}`;
  }
  async decrypt(cipher: string) {
    const [v, iv, data] = cipher.split(':');
    if (v !== 'v1' || !iv || !data) throw new Error('bad ciphertext');
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, this.key, unb64(data));
    return new TextDecoder().decode(out);
  }
}
