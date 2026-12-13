import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { chromium } from 'playwright'
import catalogue from '../source/locales/catalogue.cjs'
import registry from '../source/locales/registry.cjs'

// Exercise the deployed files, including Parcel's shared and lazy bundles.
const root = resolve(process.env.PHOTOSYNTH_BUILD_DIR || 'releases/web')
await readFile(resolve(root, 'app.html'))
const origin = 'https://photosynth.test'
const viewports = [[2000, 1200], [1366, 768], [1024, 768], [800, 600], [390, 844], [320, 480]]
const speechWorker = (await readdir(root)).find(file => /^kokoro\.worker\..*\.js$/.test(file))
assert(speechWorker, 'Speech worker was not built')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' }
const browser = await chromium.launch({
	channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
	headless: true,
	args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader'],
})
try {
	for (const entry of ['app.html', 'index.html']) {
		const context = await browser.newContext({ permissions: ['camera'], serviceWorkers: 'block', viewport: { width: 1280, height: 900 } })
		const errors = [], messages = [], missing = [], assets = []
		const bootstrapGate = Promise.withResolvers()
		let holdBootstrap = entry === 'app.html'
		await context.route('**/*', async route => {
			const url = new URL(route.request().url())
			if (url.origin !== origin) { await route.abort(); return }
			const pathname = url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname
			const file = resolve(root, '.' + decodeURIComponent(pathname))
			if (!file.startsWith(root + sep)) { await route.fulfill({ status: 400, body: 'Invalid path' }); return }
			if (holdBootstrap && route.request().resourceType() === 'script') await bootstrapGate.promise
			try {
				let body = await readFile(file)
				// Observe completion of the actual worker entrypoint without downloading a voice model.
				if (url.pathname === '/' + speechWorker) body = Buffer.concat([body, Buffer.from('\nself.postMessage({ photosynthWorkerReady: true });')])
				assets.push(url.pathname)
				await route.fulfill({ status: 200, body, contentType: types[extname(file)] || 'application/octet-stream' })
			} catch {
				missing.push(url.pathname)
				await route.fulfill({ status: 404, body: 'Not found' })
			}
		})
		const page = await context.newPage()
		page.on('pageerror', error => errors.push(error.message))
		page.on('console', message => { if (message.type() === 'error') messages.push(message.text()) })
		try {
			await page.goto(`${origin}/${entry}`, { waitUntil: holdBootstrap ? 'commit' : 'domcontentloaded', timeout: 60000 })
			if (entry === 'index.html') await page.waitForURL(url => url.pathname !== '/index.html' && url.pathname !== '/')
			if (holdBootstrap) {
				await page.waitForFunction(() => document.querySelector('#intro') && getComputedStyle(document.body).display === 'grid')
				assert.equal(await page.evaluate(() => document.documentElement.classList.contains('desktop')), true, 'Desktop layout must apply before the app modules load')
				for (const [width, height] of viewports) {
					await page.setViewportSize({ width, height })
					assert.equal(await page.locator('#intro').boundingBox(), null, `First paint shows the website hero at ${width}×${height} before it becomes dialog content`)
					assert.equal(await page.evaluate(() => getComputedStyle(document.body).gridTemplateColumns.split(' ').length), 1, `First paint has an implicit grid column at ${width}×${height}`)
				}
				await page.setViewportSize({ width: 1280, height: 900 })
				holdBootstrap = false
				bootstrapGate.resolve()
				await page.waitForLoadState('domcontentloaded')
			}
			await page.evaluate(url => new Promise((resolve, reject) => {
				const worker = new Worker(url)
				const finish = error => {
					clearTimeout(timeout)
					worker.terminate()
					error ? reject(error) : resolve()
				}
				const timeout = setTimeout(() => finish(new Error('Speech worker startup timed out')), 30000)
				worker.onmessage = event => { if (event.data?.photosynthWorkerReady) finish() }
				worker.onerror = event => finish(new Error(`Speech worker: ${event.message}`))
			}), `${origin}/${speechWorker}`)
			await page.waitForFunction(() => document.documentElement.classList.contains('player-selection'), null, { timeout: 120000 })
			if (entry === 'app.html') {
				assert.equal(await page.locator('#intro').count(), 0, 'Desktop header was not moved into the branding dialog')
				assert.equal(await page.locator('#desktop-branding').isVisible(), false, 'Branding dialog must start closed')
				await page.locator('#desktop-branding-launcher').click()
				assert.equal(await page.locator('#desktop-branding').evaluate(dialog => dialog.open), true)
				assert.equal(await page.locator('#desktop-branding-content .logo').isVisible(), true)
				await page.getByRole('button', { name: 'Close PhotoSYNTH dialog', exact: true }).click()
				assert.equal(await page.locator('#desktop-branding').isVisible(), false)
				for (const [width, height] of viewports) {
					await page.setViewportSize({ width, height })
					const layout = await page.evaluate(() => {
						const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON()
						return {
							width: document.documentElement.clientWidth,
							columns: getComputedStyle(document.body).gridTemplateColumns.split(' ').length,
							launcher: rect('#desktop-branding-launcher'), form: rect('#onboard'), start: rect('#button-start-label'),
							websiteSectionsHidden: ['#contact', '#integration', '#accessibility-inclusion', '#supported-by', '#affiliates'].every(selector => getComputedStyle(document.querySelector(selector)).display === 'none'),
							playerLabels: [...document.querySelectorAll('#player-selector label:not([hidden])')].map(label => {
								const range = document.createRange()
								range.selectNodeContents(label)
								return { bounds: label.getBoundingClientRect().toJSON(), text: range.getBoundingClientRect().toJSON(), color: getComputedStyle(label).color }
							}),
						}
					})
					assert.equal(layout.columns, 1, 'Desktop has an implicit grid column')
					assert(layout.websiteSectionsHidden, 'Website sections leaked into the desktop layout')
					for (const name of ['launcher', 'form', 'start']) {
						assert(layout[name].left >= -1 && layout[name].right <= layout.width + 1, `${name} is clipped at ${width}px`)
					}
					assert(layout.launcher.height <= 88, 'Desktop branding launcher is oversized')
					assert(layout.form.width <= 673, 'Desktop setup grows without a bound')
					for (const { bounds, text, color } of layout.playerLabels) {
						assert(!color.endsWith(', 0)'), `Player label is transparent at ${width}px`)
						assert(text.left >= bounds.left - 1 && text.right <= bounds.right + 1, `Player label text is clipped at ${width}px`)
					}
					if (width >= 1024) assert(layout.start.bottom <= height, `Start is below the fold at ${width}×${height}`)
				}
				await page.setViewportSize({ width: 1280, height: 900 })
				console.log('PASS: app.html hides the hero before bootstrap, opens its branding dialog and has unclipped desktop onboarding from 320px to 2000px')
			}
			if (entry === 'index.html') {
				const initialLocale = await page.locator('html').getAttribute('lang')
				const codes = registry.locales.filter(locale => locale.enabled && locale.code !== initialLocale).map(locale => locale.code)
				for (const code of [...codes, initialLocale]) {
					const previousDocument = await page.evaluate(() => performance.timeOrigin)
					await page.locator('[data-language-menu] > summary').click()
					await page.locator(`[data-locale-link][lang="${code}"]`).click()
					await page.waitForFunction(code => document.documentElement.lang === code, code, { timeout: 15000 })
					assert.notEqual(await page.evaluate(() => performance.timeOrigin), previousDocument, `${code}: link changed URL without loading a new document`)
					assert.equal(await page.locator('[data-summary]').first().textContent(), catalogue.createTranslator(code)('intro.summary'))
					assert.equal(await page.evaluate(() => localStorage.getItem('photosynth.locale')), code)
					// Wait for the application's navigation interceptor before testing the next link.
					await page.waitForFunction(() => document.documentElement.classList.contains('player-selection'), null, { timeout: 120000 })
				}
				assert.deepEqual(errors, [], 'Language navigation: browser errors')
				assert.deepEqual(missing, [], 'Language navigation: missing production assets')
				console.log('PASS: all enabled language links load a new baked document with the correct copy and saved language after application startup')
			}
			await page.locator('label[for=toggle-music-factory]').click()
			assert.equal(await page.locator('#toggle-music-factory').isChecked(), true)
			assert.match(await page.locator('#music-factory-feedback').textContent(), /all players/)
			await page.locator('label[for=button-start]').click()
			await page.waitForFunction(() => document.documentElement.classList.contains('loaded') || document.documentElement.classList.contains('failed'), null, { timeout: 120000 })
			assert.equal(await page.evaluate(() => document.documentElement.classList.contains('failed')), false)
			await page.waitForFunction(() => [...document.querySelectorAll('video')].some(video => video.videoWidth > 0 && video.srcObject?.getVideoTracks().some(track => track.readyState === 'live')), null, { timeout: 30000 })
			assert.equal(await page.locator('#button-music-factory').isChecked(), true)
			assert(assets.some(path => path.endsWith('.task')), 'Motion capture model was not loaded')
			assert(assets.some(path => path.endsWith('.wasm')), 'Motion capture WASM was not loaded')
			assert.deepEqual(errors, [], `${entry}: browser errors`)
			assert.deepEqual(missing, [], `${entry}: missing production assets`)
			console.log(`PASS: ${entry} loads its production bundles, onboarding, music factory, speech worker, motion capture model and live camera`)

		} catch (error) {
			const diagnostics = { entry, error: error.stack, errors, messages, missing, state: await page.evaluate(() => {
				const layout = selector => {
					const element = document.querySelector(selector)
					return element ? { bounds: element.getBoundingClientRect().toJSON(), display: getComputedStyle(element).display } : null
				}
				return {
					classes: document.documentElement.className,
					viewport: { width: innerWidth, height: innerHeight },
					layout: Object.fromEntries(['body', '#intro', '#desktop-branding', '#desktop-branding-launcher', '#onboard', '#button-start-label'].map(selector => [selector, layout(selector)])),
					videos: [...document.querySelectorAll('video')].map(video => ({
						id: video.id, width: video.videoWidth, height: video.videoHeight, readyState: video.readyState, paused: video.paused,
						tracks: video.srcObject?.getVideoTracks().map(track => ({ label: track.label, readyState: track.readyState, enabled: track.enabled })),
					})),
				}
			}).catch(() => null) }
			console.error(JSON.stringify(diagnostics, null, 2))
			const artifacts = resolve('test-results/production-startup')
			await mkdir(artifacts, { recursive: true })
			await Promise.allSettled([
				writeFile(resolve(artifacts, `${entry}.json`), JSON.stringify(diagnostics, null, 2)),
				page.screenshot({ path: resolve(artifacts, `${entry}.png`), fullPage: true, timeout: 10000 }),
			])
			throw error
		} finally {
			bootstrapGate.resolve()
			await context.close()
		}
	}
} finally {
	await browser.close()
}
