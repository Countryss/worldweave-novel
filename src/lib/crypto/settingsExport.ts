import type { AppSettings } from '../../types/openrouter';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts AppSettings (including API keys for convenient PC <-> Mobile transfer) using AES-GCM.
 */
export async function encryptSettingsBundle(
  settings: AppSettings,
  passphrase: string
): Promise<string> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('パスフレーズは4文字以上で入力してください。');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(settings));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  );

  return JSON.stringify({
    format: 'worldweave-settings-enc-v1',
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(ciphertext),
  });
}

export async function decryptSettingsBundle(
  bundleText: string,
  passphrase: string
): Promise<Partial<AppSettings>> {
  const parsed = JSON.parse(bundleText.trim());
  if (parsed?.format !== 'worldweave-settings-enc-v1') {
    throw new Error('暗号化設定フォーマットが正しくありません。');
  }
  const salt = fromBase64(parsed.salt);
  const iv = fromBase64(parsed.iv);
  const data = fromBase64(parsed.data);
  const key = await deriveKey(passphrase, salt);

  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      data as BufferSource
    );
    const json = new TextDecoder().decode(decrypted);
    return JSON.parse(json) as Partial<AppSettings>;
  } catch {
    throw new Error('復号に失敗しました。パスフレーズが正しいか確認してください。');
  }
}
