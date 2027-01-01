/** Byte order marks, and the two-byte "<" of UTF-16 without one, with the encoding each means. */
const byteSignatures: { prefix: readonly number[]; encoding: string }[] = [
  { prefix: [0xef, 0xbb, 0xbf], encoding: "utf-8" },
  { prefix: [0xff, 0xfe], encoding: "utf-16le" },
  { prefix: [0xfe, 0xff], encoding: "utf-16be" },
  { prefix: [0x3c, 0x00], encoding: "utf-16le" },
  { prefix: [0x00, 0x3c], encoding: "utf-16be" },
];

const startsWith = (bytes: Uint8Array, prefix: readonly number[]) =>
  prefix.every((byte, index) => bytes[index] === byte);

const xmlEncoding = /^<\?xml\s[^>]*?\bencoding\s*=\s*["']([A-Za-z][\w.:-]*)["']/;

// Every other encoding XML allows keeps the declaration ASCII-readable. A UTF-16 declaration on
// single-byte text is wrong, so it counts as no declaration (the UTF-8 default).
function declaredEncoding(bytes: Uint8Array) {
  const prologue = String.fromCharCode(...bytes.subarray(0, 256));
  const declared = xmlEncoding.exec(prologue)?.[1];
  return declared && !/^utf-?16/i.test(declared) ? declared : undefined;
}

function sniffedEncoding(bytes: Uint8Array): { encoding: string; declared: boolean } {
  const signature = byteSignatures.find(({ prefix }) => startsWith(bytes, prefix));
  if (signature) return { encoding: signature.encoding, declared: false };
  const declared = declaredEncoding(bytes);
  return declared ? { encoding: declared, declared: true } : { encoding: "utf-8", declared: false };
}

/**
 * Decodes a Final Draft file's bytes the way an XML parser would: a byte order mark wins,
 * then the XML declaration's `encoding`, then UTF-8. Throws rather than returning text with
 * replacement characters when the encoding is unsupported or the bytes do not match it.
 */
export function decodeFdx(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const { encoding, declared } = sniffedEncoding(bytes);
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(encoding, { fatal: true });
  } catch {
    throw new Error(`This Final Draft file uses an unsupported text encoding (${encoding}).`);
  }
  try {
    return decoder.decode(bytes);
  } catch {
    throw new Error(
      declared
        ? `This Final Draft file is not valid ${encoding} text.`
        : "This Final Draft file is not valid UTF-8 text. If it uses another encoding, declare it in the file's XML declaration.",
    );
  }
}
