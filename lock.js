// This module also runs in Node during the first import. Only the private
// data branch receives the verifier. Never put a token or verifier in Pages.
const bytes = new TextEncoder();
const random = n => crypto.getRandomValues(new Uint8Array(n));
const encode = a => btoa(String.fromCharCode(...new Uint8Array(a)));
const decode = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const context = bytes.encode('Daybook | Glasscade/daybook | v1');
async function derive(password, salt, use) {
  const raw = await crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, [use]);
  const params = {name:'PBKDF2', salt:decode(salt), iterations:600000, hash:'SHA-256'};
  if (use === 'deriveBits') return encode(await crypto.subtle.deriveBits(params, raw, 256));
  return crypto.subtle.deriveKey(params, raw, {name:'AES-GCM',length:256}, false, ['encrypt','decrypt']);
}
export async function verifier(password, salt = encode(random(16))) {
  if (!password) throw Error('Enter a password.');
  return {version:1, salt, check:await derive(password, salt, 'deriveBits')};
}
export async function verify(password, record) {
  if (record.version !== 1 || !record.salt) throw Error('Unsupported journal lock.');
  const candidate = await verifier(password, record.salt);
  if (candidate.check !== record.check) throw Error('Incorrect Daybook password.');
}
export async function seal(password, token) {
  const iv = random(12), salt = encode(random(16));
  const key = await derive(password, salt, 'deriveKey');
  const data = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context}, key, bytes.encode(token));
  return JSON.stringify({salt,iv:encode(iv),data:encode(data)});
}
export async function unseal(password, stored) {
  try {
    const record = JSON.parse(stored);
    const key = await derive(password, record.salt, 'deriveKey');
    const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(record.iv),additionalData:context}, key, decode(record.data));
    return new TextDecoder().decode(plain);
  } catch {
    throw Error('Incorrect password. If you changed it elsewhere, reconnect this device.');
  }
}
