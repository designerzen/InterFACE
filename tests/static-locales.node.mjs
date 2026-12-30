import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import pug from 'pug'
import catalogue from '../source/locales/catalogue.cjs'
import registry from '../source/locales/registry.cjs'
import { LOCALE_PREFERENCE_KEY, resolveLocale } from '../source/locales/locale.js'
import { redirectLocaleRoot } from '../source/locales/root-router.js'
import { setupLocaleNavigation } from '../source/locales/navigation.js'
import { scaffoldLocale } from '../actions/scaffold-locale.mjs'
import { checkLocales } from '../actions/check-locales.mjs'
import { getHTMLResourceReferences } from '../actions/offline-html.mjs'
const require = createRequire(import.meta.url)
const pugConfig = require('../.pugrc.js')

test('root routing uses saved choice, browser preference, parent language and English fallback', () => {
	for (const [saved, languages, expected] of [
		['en-GB', ['en-US'], '/en/gb/'], [null, ['ko-KR', 'en-US'], '/en/us/'],
		[null, ['en-AU', 'en-US'], '/en/'], [null, ['ko-KR'], '/en/'], ['../../other', ['en-GB'], '/en/gb/'],
		[null, ['fr-CA', 'en-US'], '/fr/'], [null, ['es-MX'], '/es/'], [null, ['pt-BR'], '/pt/'],
		['pt', ['fr-FR'], '/pt/'],
		[null, ['de-AT'], '/de/'], [null, ['it-CH'], '/it/'], [null, ['ja-JP'], '/ja/'], [null, ['zh-CN'], '/zh/'],
	]) {
		let redirected
		const environment = {location:{pathname:'/', href:'https://interface.place/?room=shared#pair=offer', search:'?room=shared', hash:'#pair=offer', replace:url => {redirected = url}}, navigator:{languages}, localStorage:{getItem:key => {assert.equal(key, LOCALE_PREFERENCE_KEY); return saved}}}
		redirectLocaleRoot(environment)
		assert.equal(redirected, `https://interface.place${expected}?room=shared#pair=offer`)
	}
})

test('direct language URLs never redirect and blocked storage does not prevent root routing', () => {
	assert.equal(redirectLocaleRoot({location:{pathname:'/en/us/'}}), null)
	let redirected
	const environment = {location:{pathname:'/index.html', href:'https://interface.place/index.html', search:'', hash:'', replace:url => {redirected = url}}, navigator:{languages:['en-GB']}}
	Object.defineProperty(environment, 'localStorage', {get() {throw new Error('Storage blocked')}})
	redirectLocaleRoot(environment)
	assert.equal(redirected, 'https://interface.place/en/gb/')
	assert.equal(resolveLocale({pathname:'/en/us/', savedLocale:'en-GB'}), 'en-US')
})

test('Pug renders locale catalogues into HTML before any client JavaScript runs', () => {
	for (const locale of registry.locales.filter(locale => locale.enabled)) {
		const html = pug.renderFile(`source${locale.path}index.pug`, {...pugConfig, ...pugConfig.locals, basedir:resolve('source')})
		const dom = new JSDOM(html)
		assert.equal(dom.window.document.documentElement.lang, locale.code)
		const t = catalogue.createTranslator(locale.code)
		assert.equal(dom.window.document.querySelector('#button-start').value, t('onboarding.begin'))
		assert.equal(dom.window.document.querySelector('meta[name=description]').content, t('page.description'))
		assert.ok(dom.window.document.querySelector('p.warning').textContent.includes(t('intro.warning')))
		assert.ok(dom.window.document.querySelector('.alert-accept-requests').textContent.includes(t('onboarding.cameraPermission')))
		assert.equal(dom.window.document.querySelector('#integration-title').textContent, t('integration.title'))
		assert.equal(dom.window.document.querySelector('#accessibility-inclusion-title').textContent, t('a11y.title'))
		assert.equal(dom.window.document.querySelector('#controls-list-title').textContent, t('controls.list.title'))
		assert.equal(dom.window.document.querySelector('#settings-dialog-title').textContent, t('settingsDialog.title'))
		const search = dom.window.document.querySelector('#settings-search')
		assert.equal(search.labels[0].textContent, t('settingsDialog.searchLabel'))
		assert.equal(search.placeholder, t('settingsDialog.searchPlaceholder'))
		assert.equal(dom.window.document.querySelector('#camera-upload-title').textContent, t('cameraUpload.title'))
		assert.equal(dom.window.document.querySelector('#scroll-to-top').textContent, t('footer.backToTop'))
		assert.equal(dom.window.document.querySelectorAll('[data-language-menu]').length, 1)
		assert.ok(!html.includes("t('intro."))
		dom.window.close()
	}
	const t = catalogue.createTranslator('en-US')
	assert.equal(t('intro.upgradeHint', {version:'1.2'}), 'Upgrade to the latest version v.1.2')
	assert.throws(() => t('missing.key'), /unknown message/)
	assert.throws(() => t('intro.upgradeHint'), /missing parameter/)
})

test('root fallback contains native language links and no instrument application entry', () => {
	const html = pug.renderFile('source/root.pug', {...pugConfig.locals})
	const dom = new JSDOM(html)
	assert.equal(dom.window.document.querySelectorAll('nav a').length, registry.locales.filter(locale => locale.enabled).length)
	assert.equal(dom.window.document.querySelector('script[type=module]').getAttribute('src'), 'locales/root-router.js')
	assert.equal(dom.window.document.querySelector('#app'), null)
	dom.window.close()
})

test('all enabled non-English guides translate copy while preserving challenge behaviour', async () => {
	const englishInstructions = JSON.parse(await readFile('static/locales/en/instructions.json', 'utf8'))
	const englishDirections = JSON.parse(await readFile('static/locales/en/directions.json', 'utf8'))
	const copyFields = ['title', 'message', 'hint', 'encouragement', 'congratulation', 'retryMessage']
	for (const {code} of registry.locales.filter(locale => locale.enabled && !locale.code.startsWith('en'))) {
		const instructions = JSON.parse(await readFile(`static/locales/${code}/instructions.json`, 'utf8'))
		const directions = JSON.parse(await readFile(`static/locales/${code}/directions.json`, 'utf8'))
		assert.notEqual(directions.complete.message, englishDirections.complete.message)
		for (const mode of ['basic', 'advanced']) {
			assert.equal(instructions[mode].default.length, englishInstructions[mode].default.length)
			instructions[mode].default.forEach((text, index) => {
				assert.ok(text.trim())
				assert.notEqual(text, englishInstructions[mode].default[index])
			})
			assert.equal(directions[mode].default.length, englishDirections[mode].default.length)
			directions[mode].default.forEach((challenge, index) => {
				const original = englishDirections[mode].default[index]
				for (const field of copyFields) {
					assert.ok(challenge[field].trim())
					assert.notEqual(challenge[field], original[field])
				}
				const behaviour = item => Object.fromEntries(Object.entries(item).filter(([key]) => !copyFields.includes(key)))
				assert.deepEqual(behaviour(challenge), behaviour(original))
			})
		}
		assert.equal(instructions.quickStart.length, englishInstructions.quickStart.length)
	}
})

test('offline resource discovery handles unquoted optimized HTML and the shared root base', () => {
	assert.deepEqual(getHTMLResourceReferences('<html><script type=module src=root.123.js></script>', 'index.html'), ['/root.123.js'])
	const references = getHTMLResourceReferences('<html><base href=/><script src=app.123.js></script><link rel=stylesheet href=app.css><img src="/assets/icon.png"><script src=https://example.com/remote.js></script>', 'en/gb/index.html')
	assert.ok(references.includes('/app.123.js'))
	assert.ok(references.includes('/app.css'))
	assert.ok(references.includes('/assets/icon.png'))
	assert.ok(!references.includes('/remote.js'))
})

test('choosing a menu language remembers the choice without losing session parameters', () => {
	const dom = new JSDOM('<html lang="en-US"><body><a data-locale-link href="/en/gb/" lang="en-GB">English</a></body></html>', {url:'https://interface.place/en/us/?players=2#settings', runScripts:'outside-only'})
	dom.window.eval(`(${setupLocaleNavigation.toString()})(${JSON.stringify(LOCALE_PREFERENCE_KEY)})`)
	dom.window.document.addEventListener('click', event => event.preventDefault())
	const link = dom.window.document.querySelector('a')
	link.click()
	assert.equal(dom.window.localStorage.getItem(LOCALE_PREFERENCE_KEY), 'en-GB')
	assert.equal(link.href, 'https://interface.place/en/gb/?players=2#settings')
	dom.window.close()
})

test('new languages scaffold as drafts, regional catalogues inherit, and missing messages block enablement', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'photosynth-catalogues-'))
	try {
		await mkdir(join(directory, 'source/locales/messages'), {recursive:true})
		const seed = {...registry, locales:registry.locales.filter(locale => locale.code.startsWith('en'))}
		await writeFile(join(directory, 'source/locales/registry.json'), JSON.stringify(seed))
		const entries = seed.locales.map(locale => `source${locale.path}index.pug`)
		await writeFile(join(directory, 'package.json'), JSON.stringify({targets:{web:{source:entries}}}))
		for (const locale of seed.locales) {
			await writeFile(join(directory, 'source/locales/messages', `${locale.code}.json`), await readFile(`source/locales/messages/${locale.code}.json`))
			await mkdir(join(directory, `source${locale.path}`), {recursive:true})
			await writeFile(join(directory, `source${locale.path}index.pug`), 'extends ../index.pug')
		}
		const french = await scaffoldLocale({code:'fr', name:'Français'}, directory)
		assert.equal(french.enabled, false)
		assert.ok(!(await checkLocales(directory)).some(locale => locale.code === 'fr'))
		const messagesPath = join(directory, 'source/locales/messages/fr.json')
		const messages = JSON.parse(await readFile(messagesPath, 'utf8'))
		delete messages['intro.play']
		await writeFile(messagesPath, JSON.stringify(messages))
		assert.ok(!(await checkLocales(directory)).some(locale => locale.code === 'fr'))
		await assert.rejects(scaffoldLocale({code:'fr', enable:true}, directory), /missing message intro.play/)
		messages['intro.play'] = 'Jouer en ligne !'
		await writeFile(messagesPath, JSON.stringify(messages))
		await scaffoldLocale({code:'fr', enable:true}, directory)
		const canadian = await scaffoldLocale({code:'fr-CA', name:'Français (Canada)'}, directory)
		assert.equal(canadian.parent, 'fr')
		assert.deepEqual(JSON.parse(await readFile(join(directory, 'source/locales/messages/fr-CA.json'), 'utf8')), {})
		await scaffoldLocale({code:'fr-CA', enable:true}, directory)
		assert.ok((await checkLocales(directory)).some(locale => locale.code === 'fr-CA'))
		await assert.rejects(scaffoldLocale({code:'fr', name:'Overwrite'}, directory), /already exists/)
		const state = JSON.parse(await readFile(join(directory, 'source/locales/registry.json'), 'utf8'))
		const translate = catalogue.createTranslator('fr-CA', {directory:join(directory, 'source/locales/messages'), locales:state.locales})
		assert.equal(translate('intro.play'), 'Jouer en ligne !')
		assert.equal(pug.render('p= t("intro.play")', {t:translate}), '<p>Jouer en ligne !</p>')
		await writeFile(join(directory, 'source/locales/messages/fr-CA.json'), JSON.stringify({'intro.upgradeHint':'Missing version'}))
		assert.throws(() => catalogue.createTranslator('fr-CA', {directory:join(directory, 'source/locales/messages'), locales:state.locales}), /mismatched placeholders/)
	} finally { await rm(directory, {recursive:true, force:true}) }
})
