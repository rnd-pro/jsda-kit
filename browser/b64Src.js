/**
 * @param {String} path
 * @param {String} mimeType
 * @returns {Promise<String>} Data URL
 */
export async function b64Src(path, mimeType) {
  let data = await (await fetch(path)).blob();
  let file = new File([data], undefined, {
    type: mimeType,
  });
  let reader = new FileReader();
  return new Promise((resolve, reject) => {
    reader.onload = () => {
      resolve(String(reader.result));
    };
    reader.onerror = () => {
      reject(reader.error);
    };
    reader.readAsDataURL(file);
  });
}
