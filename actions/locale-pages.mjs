import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse, TextNode } from 'node-html-parser'
import { parse as parseHTML, serialize } from 'parse5'
import { ENGLISH_LOCALES, localiseEnglish } from '../source/locales/english.js'
import { setupLocaleNavigation } from '../source/locales/navigation.js'

const textAttributes = ['title', 'aria-label', 'aria-description', 'placeholder', 'alt']
export const createLocalePage = (index, locale) => {
	// Normalize optional HTML tags with the browser parsing rules before using
	// selectors. This preserves optimized tables, selects and document structure.
	const page = parse(serialize(parseHTML(index)), { comment:true, blockTextElements:{ script:true, style:true, pre:true } })
	const html = page.querySelector('html')
	if (!html) throw new Error('Expected a complete index page')
	const walk = node => {
		if (['SCRIPT', 'STYLE', 'CODE', 'PRE', 'SVG', 'TEXTAREA'].includes(node.tagName)) return
		if (node instanceof TextNode) node.rawText = localiseEnglish(node.rawText, locale.code)
		for (const attribute of textAttributes) {
			if (node.hasAttribute?.(attribute)) node.setAttribute(attribute, localiseEnglish(node.getAttribute(attribute), locale.code))
		}
		if (node.tagName === 'INPUT' && ['submit', 'button', 'reset'].includes(node.getAttribute('type'))) {
			node.setAttribute('value', localiseEnglish(node.getAttribute('value') ?? '', locale.code))
		}
		if (node.tagName === 'META' && ['description', 'og:description', 'og:title'].includes(node.getAttribute('name') ?? node.getAttribute('property'))) {
			node.setAttribute('content', localiseEnglish(node.getAttribute('content') ?? '', locale.code))
		}
		for (const child of node.childNodes ?? []) walk(child)
	}
	walk(page)
	const head = page.querySelector('head')
	html.setAttribute('lang', locale.code)
	html.setAttribute('dir', 'ltr')
	html.setAttribute('data-locale', locale.code)
	head.querySelector('base')?.remove()
	head.insertAdjacentHTML('afterbegin', '<base href="/">')
	for (const old of head.querySelectorAll('link[rel="alternate"][hreflang], link[rel="canonical"]')) old.remove()
	for (const entry of ENGLISH_LOCALES) {
		head.insertAdjacentHTML('beforeend', `<link rel="alternate" hreflang="${entry.code}" href="${entry.path}">`)
	}
	head.insertAdjacentHTML('beforeend', `<link rel="canonical" href="${locale.path}">`)
	const manifest = head.querySelector('link[rel="manifest"]')
	manifest?.setAttribute('href', `${locale.path}manifest.webmanifest`)
	for (const link of page.querySelectorAll('a[href="/room/shared"]')) link.setAttribute('href', `${locale.path}?room=shared`)
	const links = ENGLISH_LOCALES.map(entry => `<a data-locale-link href="${entry.path}" lang="${entry.code}"${entry.code === locale.code ? ' aria-current="page"' : ''}>${entry.label}</a>`).join(' · ')
	const navigation = page.querySelector('[data-locale-navigation]')
	if (navigation) navigation.set_content(links)
	else page.querySelector('body').insertAdjacentHTML('beforeend', `<nav data-locale-navigation aria-label="Language">${links}</nav>`)
	page.querySelector('body').insertAdjacentHTML('beforeend', `<script>(${setupLocaleNavigation.toString()})()</script>`)
	return page.toString()
}

export const createLocaleManifest = (manifest, locale) => {
	const rebase = data => {
		if (Array.isArray(data)) return data.map(rebase)
		if (!data || typeof data !== 'object') return data
		return Object.fromEntries(Object.entries(data).map(([key, value]) => {
			if (['src', 'url', 'action', 'id'].includes(key) && typeof value === 'string' && !/^(?:[a-z]+:|\/\/)/i.test(value)) {
				const url = new URL(value, 'https://photosynth.invalid/')
				return [key, (key === 'url' && url.pathname === '/index.html' ? locale.path : url.pathname) + url.search + url.hash]
			}
			return [key, ['name', 'short_name', 'description', 'label'].includes(key) ? localiseEnglish(value, locale.code) : rebase(value)]
		}))
	}
	return { ...rebase(manifest), lang:locale.code, dir:'ltr', start_url:locale.path, scope:'/',
		description:localiseEnglish(manifest.description, locale.code) }
}

// Only copy fields are regionalised. Activity IDs, groups, expressions, timing,
// points and all other behaviour remain byte-for-byte equivalent JSON values.
const guideTextFields = new Set(['title', 'message', 'hint', 'encouragement', 'congratulation', 'retryMessage'])
export const localiseGuide = (data, locale, kind, field = '') => {
	if (typeof data === 'string') return kind === 'instructions' || guideTextFields.has(field) || field === 'complete' ? localiseEnglish(data, locale) : data
	if (Array.isArray(data)) return data.map(value => localiseGuide(value, locale, kind, field))
	if (data && typeof data === 'object') return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, localiseGuide(value, locale, kind, key)]))
	return data
}

export const buildLocalePages = async outputRoot => {
	const [index, manifest, files] = await Promise.all([
		readFile(resolve(outputRoot, 'index.html'), 'utf8'),
		readFile(resolve(outputRoot, 'manifest.webmanifest'), 'utf8').then(JSON.parse),
		readdir(resolve(outputRoot, 'locales', 'en')),
	])
	for (const locale of ENGLISH_LOCALES) {
		const directory = resolve(outputRoot, locale.path.slice(1))
		await mkdir(directory, { recursive:true })
		await writeFile(resolve(directory, 'index.html'), createLocalePage(index, locale))
		await writeFile(resolve(directory, 'manifest.webmanifest'), JSON.stringify(createLocaleManifest(manifest, locale), null, 2))
		if (locale.code === 'en') continue
		const guideDirectory = resolve(outputRoot, 'locales', locale.code)
		await mkdir(guideDirectory, { recursive:true })
		for (const file of files.filter(file => /^(instructions|directions).*\.json$/.test(file))) {
			const data = JSON.parse(await readFile(resolve(outputRoot, 'locales', 'en', file), 'utf8'))
			await writeFile(resolve(guideDirectory, file), JSON.stringify(localiseGuide(data, locale.code, file.startsWith('instructions') ? 'instructions' : 'directions'), null, 2))
		}
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	await buildLocalePages(resolve(import.meta.dirname, '..', 'releases', 'web'))
	console.log('English pages ready: /en/, /en/gb/, /en/us/.')
}
