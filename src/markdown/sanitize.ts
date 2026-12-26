import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema, type Options } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import { defaultUrlTransform } from 'react-markdown'

/**
 * Markdown files come from anywhere, and the page they are shown on holds the
 * reader's comments and API key. HTML in them is limited to what GitHub allows
 * plus media: no scripts, no frames, no event handlers, no styles that could
 * draw over the app.
 */
const schema: Options = {
  ...defaultSchema,
  // Links in the document point at the ids it was written with.
  clobberPrefix: '',
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    'abbr',
    'audio',
    'caption',
    'center',
    'cite',
    'col',
    'colgroup',
    'dfn',
    'figcaption',
    'figure',
    'mark',
    'small',
    'time',
    'u',
    'video',
    'wbr',
  ],
  attributes: {
    ...defaultSchema.attributes,
    img: [...(defaultSchema.attributes?.img ?? []), 'loading'],
    audio: ['src', 'controls', 'loop'],
    video: ['src', 'controls', 'loop', 'muted', 'poster', 'width', 'height'],
    source: [...(defaultSchema.attributes?.source ?? []), 'src', 'type'],
  },
  protocols: {
    ...defaultSchema.protocols,
    src: ['http', 'https', 'data'],
    poster: ['http', 'https', 'data'],
  },
}

export const markdownRemarkPlugins = [remarkGfm]

export const markdownRehypePlugins: [typeof rehypeRaw, [typeof rehypeSanitize, Options]] = [
  rehypeRaw,
  [rehypeSanitize, schema],
]

/** Pictures embedded in the file itself are fine; `data:` pages are not. */
export function markdownUrl(url: string, key: string) {
  return key === 'src' && /^data:image\//i.test(url) ? url : defaultUrlTransform(url)
}
