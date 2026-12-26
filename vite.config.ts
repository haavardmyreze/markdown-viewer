import { cp, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const PDFJS_ASSET_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs']

/**
 * Files pdf.js fetches on demand: character maps for CJK text, stand-ins for
 * fonts a PDF does not embed, and the JPEG 2000 / JBIG2 decoders scans use.
 * Without them those pages render blank or with the wrong glyphs.
 */
function pdfjsAssets(): Plugin {
  const packageDir = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist')
  let outDir = ''
  let building = false

  return {
    name: 'pdfjs-assets',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
      building = config.command === 'build'
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs', (request, response, next) => {
        const relative = path.normalize(
          decodeURIComponent((request.url ?? '').split('?')[0]),
        ).replace(/^[/\\]+/, '')
        if (!PDFJS_ASSET_DIRS.includes(relative.split(path.sep)[0])) {
          next()
          return
        }

        readFile(path.join(packageDir, relative)).then(
          (data) => {
            if (relative.endsWith('.wasm')) {
              response.setHeader('Content-Type', 'application/wasm')
            } else if (relative.endsWith('.js')) {
              response.setHeader('Content-Type', 'text/javascript')
            }
            response.end(data)
          },
          () => next(),
        )
      })
    },
    async closeBundle() {
      // Vitest and the dev server close bundles too, without an output folder.
      if (!building) {
        return
      }
      for (const dir of PDFJS_ASSET_DIRS) {
        await cp(path.join(packageDir, dir), path.join(outDir, 'pdfjs', dir), {
          recursive: true,
        })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), pdfjsAssets()],
  // The browser tests in e2e/ have their own runner.
  test: { include: ['src/**/*.test.{ts,tsx}'] },
})
