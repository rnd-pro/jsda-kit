/**
 * 
 * @param {String} str 
 * @returns {Promise<String>}
 */
export async function getHash(str) {
  let data = new TextEncoder().encode(str);
  let hash = await crypto.subtle.digest('SHA-1', data);
  let u8 = new Uint8Array(hash);
  let hashString = Array.from(u8).map((b) => {
    return b.toString(16).padStart(2, '0');
  }).join('');
  return hashString;
}
