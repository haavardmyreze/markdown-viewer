export type HashImport = {
  fileName: string
  mime: string
  data: ArrayBuffer
}

function decodeBase64(base64: string) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes.buffer
}

/** A file handed over in the URL fragment, which never reaches the server. */
export function parseHashImport(hash: string): HashImport | null {
  const match = /^#import=(.+)$/i.exec(hash)
  if (!match?.[1]) {
    return null
  }

  try {
    const payload = JSON.parse(decodeURIComponent(match[1])) as {
      name?: string
      mime?: string
      text?: string
      base64?: string
    }
    if (!payload?.name) {
      return null
    }

    const data =
      payload.text != null
        ? new TextEncoder().encode(payload.text).buffer
        : payload.base64
          ? decodeBase64(payload.base64)
          : null

    return data && { fileName: payload.name, mime: payload.mime ?? '', data }
  } catch {
    return null
  }
}
