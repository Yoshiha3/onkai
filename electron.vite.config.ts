import { cpSync, existsSync, mkdirSync, readdirSync } from 'fs'
import { join, resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { build as esbuild } from 'esbuild'
import type { Plugin } from 'vite'
import { PRODUCTION_CSP } from './src/main/security'

function injectProductionCspPlugin(): Plugin {
  return {
    name: 'onkai-production-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: PRODUCTION_CSP
          },
          injectTo: 'head-prepend'
        }
      ]
    }
  }
}

const sharedAlias = {
  '@core': resolve(__dirname, 'src/core'),
  '@codecs': resolve(__dirname, 'src/codecs'),
  '@packs': resolve(__dirname, 'src/packs'),
  '@audio': resolve(__dirname, 'src/audio'),
  '@visualizers': resolve(__dirname, 'src/visualizers'),
  '@platform': resolve(__dirname, 'src/platform'),
  '@persistence': resolve(__dirname, 'src/persistence'),
  '@renderer': resolve(__dirname, 'src/renderer')
}

function buildVisualizerBundlesPlugin(): Plugin {
  return {
    name: 'onkai-visualizer-bundles',
    async buildStart() {
      const outBase = resolve(__dirname, 'out/visualizers')
      const sandboxOut = join(outBase, 'sandbox')
      const packsOut = join(outBase, 'packs')
      mkdirSync(sandboxOut, { recursive: true })
      mkdirSync(packsOut, { recursive: true })

      const commonEsbuild = {
        bundle: true,
        format: 'esm' as const,
        platform: 'browser' as const,
        target: 'es2022',
        alias: sharedAlias
      }

      const builds: Promise<unknown>[] = [
        esbuild({
          ...commonEsbuild,
          entryPoints: [resolve(__dirname, 'src/visualizers/sandbox/host.ts')],
          outfile: join(sandboxOut, 'host.js')
        })
      ]

      const manifestsRoot = resolve(__dirname, 'resources/visualizers')
      if (existsSync(manifestsRoot)) {
        for (const entry of readdirSync(manifestsRoot, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue
          const packId = entry.name
          const srcDir = join(manifestsRoot, packId)
          const destDir = join(packsOut, packId)
          mkdirSync(destDir, { recursive: true })
          cpSync(srcDir, destDir, { recursive: true })

          const tsEntry = resolve(__dirname, 'src/visualizers/builtins', `${packId}.ts`)
          if (existsSync(tsEntry)) {
            builds.push(
              esbuild({
                ...commonEsbuild,
                entryPoints: [tsEntry],
                outfile: join(destDir, 'index.js')
              })
            )
          }
        }
      }

      await Promise.all(builds)
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin(), buildVisualizerBundlesPlugin()],
    resolve: { alias: sharedAlias },
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts') }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: sharedAlias },
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/preload/index.ts') }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias: sharedAlias },
    plugins: [react(), injectProductionCspPlugin()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/renderer/index.html') }
      }
    }
  }
})
