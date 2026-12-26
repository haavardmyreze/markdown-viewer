/**
 * Bytes to text. UTF-8 first; a file that is not valid UTF-8 is most often a
 * CSV or script saved by a Windows program in the local code page.
 */
export function decodeText(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(data)
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(data)
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1252').decode(data)
  }
}
