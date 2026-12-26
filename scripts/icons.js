// Renders public/icon.svg into the PNG icons beside it, with the Chromium of Playwright.
import { chromium } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const folder = new URL('../public/', import.meta.url)
const rounded = await readFile(new URL('icon.svg', folder), 'utf8')
// The system cuts these to its own shape, so the ground goes to the edges.
const fullBleed = rounded.replace(' rx="112"', '')
if (fullBleed === rounded) throw new Error('icon.svg: the corner radius to remove is not there')

const icons = [
  ['icon-192.png', 192, rounded],
  ['icon-512.png', 512, rounded],
  ['icon-maskable-512.png', 512, fullBleed],
  ['apple-touch-icon.png', 180, fullBleed],
]

const browser = await chromium.launch()
const page = await browser.newPage()
for (const [name, size, svg] of icons) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  await page.screenshot({ path: fileURLToPath(new URL(name, folder)), omitBackground: true })
}
await browser.close()
