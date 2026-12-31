import '../actions/audiobus-typescript.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { ENGLISH_LOCALES, getPathLocale, localiseEnglish, resolveEnglishLocale } from '../source/locales/english.js'
import { buildLocalePages, createLocalePage, createLocaleManifest, localiseGuide } from '../actions/locale-pages.mjs'
import { getRoomURL } from '../source/network/room-url.js'
import pug from 'pug'
import catalogue from '../source/locales/catalogue.cjs'
import registry from '../source/locales/registry.cjs'

const index = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><link rel="manifest" href="manifest.webmanifest"><script type="module" src="index.123.js"></script><style>.colour {color:red}</style></head><body><label for="colour">Favourite colour</label><input id="colour" placeholder="Choose colours"><button title="Quantise notes">Quantise</button><p>Optimised visualiser in the centre</p><script>const colour='favourite'</script><a href="#settings">Settings</a><a href="/room/shared">Join</a><code>colour</code></body></html>`
const manifest = { id:'com.designerzen.interface', start_url:'./index.html', description:'Colourful music', icons:[{src:'assets/icon.png'}], screenshots:[{src:'assets/screen.png', label:'Colourful notes'}], shortcuts:[{name:'Favourite', url:'./index.html?players=2'}] }

test('explicit locale routes override browser preferences and retain regions', () => {
	for (const locale of ENGLISH_LOCALES) {
		for (const path of [locale.path, locale.path.slice(0, -1), `${locale.path}index.html`]) {
			assert.equal(getPathLocale(path), locale.code)
			assert.equal(resolveEnglishLocale({pathname:path, languages:['fr-FR', 'en-US']}), locale.code)
		}
	}
	assert.equal(resolveEnglishLocale({languages:['fr-FR', 'en-US']}), 'fr')
	assert.equal(resolveEnglishLocale({languages:['en-AU', 'en-US']}), 'en')
	assert.equal(resolveEnglishLocale({languages:['ko-KR']}), 'en')
	assert.equal(resolveEnglishLocale({pageLocale:'en-GB', languages:['en-US']}), 'en-GB')
	for (const path of ['/en/gb/extra', '/english/', '/en/zz/']) assert.equal(getPathLocale(path), null)
})

test('English regional spellings preserve case and general English copy', () => {
	assert.equal(localiseEnglish('Favourite COLOUR, quantise in the centre', 'en-US'), 'Favorite COLOR, quantize in the center')
	assert.equal(localiseEnglish('Favorite color visualizer', 'en-GB'), 'Favourite colour visualiser')
	assert.equal(localiseEnglish('Favourite color', 'en'), 'Favourite color')
})

test('room invitations preserve the locale route and existing player settings', () => {
	const url = getRoomURL('https://interface.place/en/gb/?players=2', 'shared')
	assert.equal(url.pathname, '/en/gb/')
	assert.equal(url.searchParams.get('room'), 'shared')
	assert.equal(url.searchParams.get('players'), '2')
})

test('speech selects a matching region, then language, then device default', async () => {
	globalThis.window = {}
	try {
		const { selectSpeechVoice } = await import('../source/audio/speech.js')
		const voices = [{lang:'fr-FR', name:'French', default:true}, {lang:'en-US', name:'US'}, {lang:'en-GB', name:'UK'}]
		assert.equal(selectSpeechVoice(voices, 'en-GB').name, 'UK')
		assert.equal(selectSpeechVoice(voices, 'en-US').name, 'US')
		assert.equal(selectSpeechVoice(voices, 'en-AU').name, 'US')
		assert.equal(selectSpeechVoice(voices, 'de-DE').name, 'French')
	} finally { delete globalThis.window }
})

test('page finalisation preserves already-rendered copy, assets, scripts and identifiers', () => {
	for (const locale of ENGLISH_LOCALES) {
		const dom = new JSDOM(createLocalePage(index, locale), {url:`https://interface.place${locale.path}?players=2#settings`, runScripts:'outside-only'})
		const { document } = dom.window
		assert.equal(document.documentElement.lang, locale.code)
		assert.equal(document.documentElement.dataset.locale, locale.code)
		assert.equal(document.querySelector('script[type=module]').src, 'https://interface.place/index.123.js')
		assert.equal(document.querySelector('link[rel=manifest]').href, `https://interface.place${locale.path}manifest.webmanifest`)
		assert.equal(document.querySelector('#colour').id, 'colour')
		assert.equal(document.querySelector('style').textContent, '.colour {color:red}')
		assert.equal(document.querySelector('script:not([type])').textContent, "const colour='favourite'")
		assert.equal(document.querySelector('code').textContent, 'colour')
		assert.equal(document.querySelector('label').textContent, 'Favourite colour')
		assert.equal(document.querySelector('button').title, 'Quantise notes')
		assert.equal(document.querySelector('input').placeholder, 'Choose colours')
		assert.equal(document.querySelector('[data-locale-navigation]'), null)
		dom.window.eval([...document.querySelectorAll('script')].at(-1).textContent)
		document.querySelector('a[href="#settings"]').click()
		assert.equal(dom.window.location.pathname, locale.path)
		assert.equal(dom.window.location.search, '?players=2')
		assert.equal(document.querySelector('a[href$="?room=shared"]').pathname, locale.path)
		dom.window.close()
	}
})

test('regional PWA manifests retain app identity, shared assets and locale shortcuts', () => {
	for (const locale of ENGLISH_LOCALES) {
		const output = createLocaleManifest(manifest, locale)
		assert.equal(output.id, '/com.designerzen.interface')
		assert.equal(output.start_url, locale.path)
		assert.equal(output.scope, '/')
		assert.equal(output.lang, locale.code)
		assert.equal(output.icons[0].src, '/assets/icon.png')
		assert.equal(output.screenshots[0].src, '/assets/screen.png')
		assert.equal(output.shortcuts[0].url, `${locale.path}?players=2`)
	}
})

test('compact language disclosure preserves settings and closes with Escape or an outside click', async () => {
	const menu = pug.render(await readFile('source/partials/language-menu.pug', 'utf8'), {
		t:catalogue.createTranslator('en'), locale:catalogue.getLocale('en'), supportedLocales:registry.locales.filter(locale => locale.enabled),
	})
	for (const locale of ENGLISH_LOCALES) {
		const dom = new JSDOM(createLocalePage(index.replace('<body>', `<body>${menu}`), locale), {
			url:`https://interface.place${locale.path}?players=2#settings`, runScripts:'outside-only',
		})
		const {document, KeyboardEvent} = dom.window
		const disclosure = document.querySelector('[data-language-menu]')
		assert.equal(disclosure.open, false)
		assert.equal(disclosure.querySelector('summary').textContent, 'Language')
		assert.ok(disclosure.querySelector('summary svg[aria-hidden=true]'))
		assert.equal(disclosure.querySelector('[aria-current=page]').lang, locale.code)
		dom.window.eval([...document.querySelectorAll('script')].at(-1).textContent)
		for (const link of disclosure.querySelectorAll('[data-locale-link]')) {
			assert.equal(link.search, '?players=2')
			assert.equal(link.hash, '#settings')
		}
		disclosure.open = true
		document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))
		assert.equal(disclosure.open, false)
		assert.equal(document.activeElement, disclosure.querySelector('summary'))
		disclosure.open = true
		document.querySelector('button').click()
		assert.equal(disclosure.open, false)
		dom.window.close()
	}
})

test('optimized HTML with omitted head/body tags keeps import maps before application scripts', () => {
	const optimized = '<!doctype html><html lang=en-GB><script type=importmap>{"imports":{"app":"./index.js"}}</script><meta charset=utf-8><title>Colour</title><link rel=manifest href=manifest.webmanifest><header>Favourite colour</header><main>Music<table><tr><td>Colour<td>Centre</table><select><option value=colour>Colour<option value=centre>Centre</select></main><script type=module src=index.js></script></html>'
	const dom = new JSDOM(createLocalePage(optimized, ENGLISH_LOCALES[2]), {url:'https://interface.place/en/us/'})
	const {document} = dom.window
	assert.equal(document.head.firstElementChild.tagName, 'BASE')
	assert.equal(document.head.querySelector('script[type=importmap]').textContent, '{"imports":{"app":"./index.js"}}')
	assert.equal(document.title, 'Colour')
	assert.equal(document.body.querySelector('header').textContent, 'Favourite colour')
	assert.equal(document.body.querySelector('script[type=module]').src, 'https://interface.place/index.js')
	assert.equal(document.querySelectorAll('table td').length, 2)
	assert.equal(document.querySelectorAll('select option').length, 2)
	assert.equal(document.querySelector('select').value, 'colour')
	assert.equal(document.querySelector('select option').textContent, 'Colour')
	dom.window.close()
})

test('guide regionalisation preserves activity behaviour and identifiers', () => {
	const data = {basic:{default:[{id:'colour', title:'Favourite colour', message:'Move to the centre', points:10, expects:{type:'expression', group:'colour', emoji:['😀']}}], blocks:[{from:10, for:20, directions:[]}]}, complete:{message:'Colourful!'}}
	const output = localiseGuide(data, 'en-US', 'directions')
	assert.equal(output.basic.default[0].title, 'Favorite color')
	assert.equal(output.basic.default[0].message, 'Move to the center')
	assert.deepEqual(output.basic.default[0].expects, data.basic.default[0].expects)
	assert.equal(output.basic.default[0].id, 'colour')
	assert.deepEqual(output.basic.blocks, data.basic.blocks)
})

test('build writes all enabled indexes, manifests and regional guides', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'photosynth-locales-'))
	try {
		await mkdir(join(directory, 'locales/en'), {recursive:true})
		await writeFile(join(directory, 'index.html'), index)
		await writeFile(join(directory, 'root.html'), '<html><head></head><body>Language router</body></html>')
		for (const locale of registry.locales.filter(locale => locale.enabled)) {
			await mkdir(join(directory, locale.path.slice(1)), {recursive:true})
			await writeFile(join(directory, locale.path.slice(1), 'index.html'), index)
		}
		await writeFile(join(directory, 'manifest.webmanifest'), JSON.stringify(manifest))
		await writeFile(join(directory, 'locales/en/instructions.json'), JSON.stringify({basic:['Centre your face']}))
		await buildLocalePages(directory)
		for (const locale of registry.locales.filter(locale => locale.enabled)) {
			const html = await readFile(join(directory, locale.path.slice(1), 'index.html'), 'utf8')
			assert.ok(html.includes(`lang="${locale.code}"`))
		}
		assert.equal(JSON.parse(await readFile(join(directory, 'locales/en-US/instructions.json'), 'utf8')).basic[0], 'Center your face')
		assert.equal(await readFile(join(directory, 'index.html'), 'utf8'), '<html><head></head><body>Language router</body></html>')
	} finally { await rm(directory, {recursive:true, force:true}) }
})
