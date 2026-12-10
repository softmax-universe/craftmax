// Optional inline vision inputs. Text-only requests retain their existing keys.
// Bytes, not file paths/URLs, are snapshotted and included in recording identity.
export function imageInputs(images) {
  if (!Array.isArray(images) || images.length < 1 || images.length > 4) throw new TypeError('Expected 1..4 images');
  return images.map(image => {
    if (!image || Object.getPrototypeOf(image) !== Object.prototype
      || Object.keys(image).length !== 2 || image.mediaType !== 'image/png'
      || typeof image.data !== 'string' || !image.data.length || image.data.length > 1_398_104
      || image.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(image.data)) {
      throw new TypeError('Expected bounded inline PNG base64');
    }
    const bytes = Buffer.from(image.data, 'base64');
    if (bytes.length > 1_048_576 || bytes.toString('base64') !== image.data
      || !bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new TypeError('Invalid PNG image');
    return {mediaType:'image/png', data:image.data};
  });
}
