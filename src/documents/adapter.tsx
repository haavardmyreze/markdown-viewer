// Format-adapter registry: everything the app needs to support a document
// format lives in one adapter entry. Adding a new format (epub, …) means
// adding one adapter here — no new shells, no App.tsx surgery.

import type { ComponentType } from 'react'
import type { DocumentFormat, DocumentSource } from './types'
import type { Theme, ThemePreference } from '../theme'
import type { LibraryDoc } from '../library'
import { hashArrayBuffer } from '../documentKey'
import { CODE_EXTENSIONS } from '../code/codeExtensions'
import { IMAGE_EXTENSIONS_LIST } from '../image/imageFormat'
import { decodeText } from '../text/decodeText'

export type ReaderProps = {
  source: DocumentSource
  fileName: string
  docKey: string
  theme: Theme
  themePreference: ThemePreference
  onSelectTheme: (preference: ThemePreference) => void
  onHome: () => void
  onOpenLibrary: (doc: LibraryDoc) => void
}

export type ReadResult = {
  source: DocumentSource
  fingerprint: string
}

export type DocumentAdapter = {
  format: DocumentFormat
  label: string
  /** Lowercase extensions including the dot, e.g. ['.md', '.markdown']. */
  extensions: string[]
  mimeTypes: string[]
  /** Turn a file's bytes, wherever they came from, into a document. */
  read: (data: ArrayBuffer, fileName: string) => Promise<ReadResult>
  /** Readers are fetched when first needed, not with the library page. */
  loadReader: () => Promise<ComponentType<ReaderProps>>
}

/** What every reader takes, less the document itself. */
function shellProps({ source: _source, ...rest }: ReaderProps) {
  return rest
}

const markdownAdapter: DocumentAdapter = {
  format: 'markdown',
  label: 'Markdown',
  extensions: ['.md', '.markdown'],
  mimeTypes: ['text/markdown', 'text/plain'],
  read: async (data) => {
    const content = decodeText(data)
    return { source: { format: 'markdown', content }, fingerprint: content }
  },
  loadReader: async () => {
    const { default: MarkdownReader } = await import('../Reader')
    return (props) =>
      props.source.format === 'markdown' ? (
        <MarkdownReader {...shellProps(props)} markdown={props.source.content} />
      ) : null
  },
}

const pdfAdapter: DocumentAdapter = {
  format: 'pdf',
  label: 'PDF',
  extensions: ['.pdf'],
  mimeTypes: ['application/pdf'],
  read: async (data) => ({
    source: { format: 'pdf', data },
    fingerprint: hashArrayBuffer(data),
  }),
  loadReader: async () => {
    const { default: PdfReader } = await import('../pdf/PdfReader')
    return (props) =>
      props.source.format === 'pdf' ? (
        <PdfReader {...shellProps(props)} pdfSource={props.source.data} />
      ) : null
  },
}

const csvAdapter: DocumentAdapter = {
  format: 'csv',
  label: 'CSV',
  extensions: ['.csv'],
  mimeTypes: ['text/csv'],
  read: async (data) => {
    const content = decodeText(data)
    return { source: { format: 'csv', content }, fingerprint: content }
  },
  loadReader: async () => {
    const { default: CsvReader } = await import('../csv/CsvReader')
    return (props) =>
      props.source.format === 'csv' ? (
        <CsvReader {...shellProps(props)} csvContent={props.source.content} />
      ) : null
  },
}

const excelAdapter: DocumentAdapter = {
  format: 'excel',
  label: 'Excel',
  extensions: ['.xlsx', '.xls'],
  mimeTypes: [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
  ],
  read: async (data) => {
    const { excelToCsv } = await import('../excel/excelToCsv')
    const content = excelToCsv(data)
    return { source: { format: 'excel', content }, fingerprint: content }
  },
  loadReader: async () => {
    const { default: CsvReader } = await import('../csv/CsvReader')
    return (props) =>
      props.source.format === 'excel' ? (
        <CsvReader {...shellProps(props)} csvContent={props.source.content} />
      ) : null
  },
}

const docxAdapter: DocumentAdapter = {
  format: 'docx',
  label: 'Word',
  // Modern OOXML .docx only — docx-preview can't parse the legacy binary
  // .doc format.
  extensions: ['.docx'],
  mimeTypes: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  read: async (data) => ({
    source: { format: 'docx', data },
    fingerprint: hashArrayBuffer(data),
  }),
  loadReader: async () => {
    const { default: DocxReader } = await import('../docx/DocxReader')
    return (props) =>
      props.source.format === 'docx' ? (
        <DocxReader {...shellProps(props)} docxData={props.source.data} />
      ) : null
  },
}

const pptxAdapter: DocumentAdapter = {
  format: 'pptx',
  label: 'PowerPoint',
  extensions: ['.pptx'],
  mimeTypes: [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
  read: async (data) => ({
    source: { format: 'pptx', data },
    fingerprint: hashArrayBuffer(data),
  }),
  loadReader: async () => {
    const { default: PptxReader } = await import('../pptx/PptxReader')
    return (props) =>
      props.source.format === 'pptx' ? (
        <PptxReader {...shellProps(props)} pptxData={props.source.data} />
      ) : null
  },
}

const imageAdapter: DocumentAdapter = {
  format: 'image',
  label: 'Image',
  extensions: IMAGE_EXTENSIONS_LIST,
  mimeTypes: [
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'image/bmp',
    'image/avif',
    'image/tiff',
    'image/x-exr',
    'image/vnd.radiance',
  ],
  read: async (data, fileName) => ({
    source: { format: 'image', data, fileName },
    fingerprint: hashArrayBuffer(data),
  }),
  loadReader: async () => {
    const { default: ImageReader } = await import('../image/ImageReader')
    return (props) =>
      props.source.format === 'image' ? (
        <ImageReader {...shellProps(props)} imageData={props.source.data} />
      ) : null
  },
}

const codeAdapter: DocumentAdapter = {
  format: 'code',
  label: 'Code',
  extensions: [...CODE_EXTENSIONS],
  mimeTypes: [
    'application/json',
    'application/javascript',
    'text/javascript',
    'application/typescript',
    'text/x-python',
    'application/x-python',
    'text/x-java-source',
    'text/x-c',
    'text/x-c++',
    'text/x-go',
    'text/x-rust',
    'text/x-kotlin',
    'text/x-sql',
    'text/x-csharp',
    'text/x-shellscript',
    'text/css',
    'application/xml',
    'text/xml',
    'application/x-yaml',
    'text/yaml',
  ],
  read: async (data, fileName) => {
    const { detectCodeLanguage } = await import('../code/detectLanguage')
    const content = decodeText(data)
    const language = detectCodeLanguage(fileName, content)
    return { source: { format: 'code', content, language }, fingerprint: content }
  },
  loadReader: async () => {
    const { default: CodeReader } = await import('../code/CodeReader')
    return (props) =>
      props.source.format === 'code' ? (
        <CodeReader
          {...shellProps(props)}
          content={props.source.content}
          language={props.source.language}
        />
      ) : null
  },
}

export const DOCUMENT_ADAPTERS: DocumentAdapter[] = [
  markdownAdapter,
  pdfAdapter,
  csvAdapter,
  excelAdapter,
  docxAdapter,
  pptxAdapter,
  imageAdapter,
  codeAdapter,
]

const FALLBACK_ADAPTER = markdownAdapter

export function adapterForFormat(format: DocumentFormat): DocumentAdapter {
  return (
    DOCUMENT_ADAPTERS.find((adapter) => adapter.format === format) ??
    FALLBACK_ADAPTER
  )
}

const readerComponents = new Map<DocumentFormat, ComponentType<ReaderProps>>()

/** The reader for a format, if it has been fetched already. */
export function loadedReader(format: DocumentFormat) {
  return readerComponents.get(format)
}

export async function preloadReader(format: DocumentFormat) {
  const loaded = readerComponents.get(format)
  if (loaded) {
    return loaded
  }

  const component = await adapterForFormat(format).loadReader()
  readerComponents.set(format, component)
  return component
}

/** Value for <input accept="…"> covering every supported format. */
export function importAcceptString(): string {
  const parts = new Set<string>()
  for (const adapter of DOCUMENT_ADAPTERS) {
    adapter.extensions.forEach((extension) => parts.add(extension))
    adapter.mimeTypes.forEach((mime) => parts.add(mime))
  }
  return [...parts].join(',')
}
