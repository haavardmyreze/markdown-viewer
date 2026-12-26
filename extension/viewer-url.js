const VIEWER_ORIGIN = 'https://markdown-viewer-beta-eight.vercel.app'

function viewerHomeUrl() {
  return `${VIEWER_ORIGIN}/`
}

function viewerMarkdownUrl(markdownUrl) {
  const url = new URL(VIEWER_ORIGIN)
  if (markdownUrl) {
    url.searchParams.set('src', markdownUrl)
  }
  return url.toString()
}

/** Carries a local file in the fragment, which browsers never send to the server. */
function viewerImportUrl(name, text) {
  const payload = JSON.stringify({ name, mime: 'text/markdown', text })
  return `${VIEWER_ORIGIN}/#import=${encodeURIComponent(payload)}`
}

function isFileMarkdownUrl(url) {
  try {
    return new URL(url).protocol === 'file:'
  } catch {
    return false
  }
}
