import type { DocumentFormat } from './types'
import { isCodeFileName } from '../code/codeExtensions'
import { imageKindFromBytes, isImageFileName } from '../image/imageFormat'

function knownFormatFromFileName(fileName: string): DocumentFormat | null {
  if (/\.(md|markdown)$/i.test(fileName)) {
    return 'markdown'
  }

  if (/\.pdf$/i.test(fileName)) {
    return 'pdf'
  }

  if (/\.csv$/i.test(fileName)) {
    return 'csv'
  }

  if (/\.xlsx?$/i.test(fileName)) {
    return 'excel'
  }

  if (/\.docx$/i.test(fileName)) {
    return 'docx'
  }

  if (/\.pptx$/i.test(fileName)) {
    return 'pptx'
  }

  if (isImageFileName(fileName)) {
    return 'image'
  }

  if (isCodeFileName(fileName)) {
    return 'code'
  }

  return null
}

/** Null when the type says nothing useful about the format. */
export function detectFormatFromMime(mime: string): DocumentFormat | null {
  const normalized = mime.toLowerCase().split(';')[0]?.trim() ?? ''

  if (normalized === 'application/pdf') {
    return 'pdf'
  }

  if (normalized === 'text/csv') {
    return 'csv'
  }

  if (
    normalized === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    normalized === 'application/vnd.ms-excel'
  ) {
    return 'excel'
  }

  if (
    normalized === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx'
  }

  if (
    normalized ===
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    return 'pptx'
  }

  if (normalized.startsWith('image/')) {
    return 'image'
  }

  if (
    normalized === 'application/json' ||
    normalized === 'application/javascript' ||
    normalized === 'text/javascript' ||
    normalized === 'application/typescript' ||
    normalized === 'text/x-python' ||
    normalized === 'application/x-python' ||
    normalized === 'text/x-java-source' ||
    normalized === 'text/x-c' ||
    normalized === 'text/x-c++' ||
    normalized === 'text/x-go' ||
    normalized === 'text/x-rust' ||
    normalized === 'text/x-kotlin' ||
    normalized === 'text/x-sql' ||
    normalized === 'text/x-csharp' ||
    normalized === 'text/x-shellscript' ||
    normalized === 'text/css' ||
    normalized === 'application/xml' ||
    normalized === 'text/xml' ||
    normalized === 'application/x-yaml' ||
    normalized === 'text/yaml'
  ) {
    return 'code'
  }

  if (normalized === 'text/markdown') {
    return 'markdown'
  }

  return null
}

function startsWithAscii(bytes: Uint8Array, text: string, offset = 0) {
  return [...text].every((char, index) => bytes[offset + index] === char.charCodeAt(0))
}

function detectFormatFromBytes(data: ArrayBuffer): DocumentFormat | null {
  // The PDF header may sit anywhere in the first kilobyte.
  const head = new Uint8Array(data, 0, Math.min(data.byteLength, 1024))
  for (let index = 0; index + 5 <= head.length; index += 1) {
    if (head[index] === 0x25 && startsWithAscii(head, '%PDF-', index)) {
      return 'pdf'
    }
  }

  if (imageKindFromBytes(data)) {
    return 'image'
  }

  if (startsWithAscii(head, 'PK')) {
    // The part names of an Office file are stored uncompressed in its
    // directory, at the end of the zip.
    const directory = new TextDecoder('latin1').decode(
      new Uint8Array(data, Math.max(0, data.byteLength - 262_144)),
    )
    if (directory.includes('word/document')) {
      return 'docx'
    }
    if (directory.includes('ppt/presentation')) {
      return 'pptx'
    }
    if (directory.includes('xl/workbook')) {
      return 'excel'
    }
  }

  return null
}

/**
 * What a file is: by its name when that says, then by what the server called
 * it, then by its first bytes. Links such as `/download?id=7` have no
 * extension, and would otherwise all open as Markdown.
 */
export function detectFormat(
  fileName: string,
  data: ArrayBuffer,
  mime = '',
): DocumentFormat {
  return (
    knownFormatFromFileName(fileName) ??
    detectFormatFromMime(mime) ??
    detectFormatFromBytes(data) ??
    'markdown'
  )
}
