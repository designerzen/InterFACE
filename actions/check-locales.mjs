import { readFile, access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import catalogue from '../source/locales/catalogue.cjs'

export const checkLocales = async (projectRoot = resolve(import.meta.dirname, '..')) => {
	const localeRoot = resolve(projectRoot, 'source/locales')
	const registry = JSON.parse(await readFile(resolve(localeRoot, 'registry.json'), 'utf8'))
	const packageData = JSON.parse(await readFile(resolve(projectRoot, 'package.json'), 'utf8'))
	const paths = new Set(), codes = new Set()
	for (const locale of registry.locales) {
		if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(locale.code)) throw new Error(`Invalid locale code: ${locale.code}`)
		if (!/^\/(?:[a-z0-9]+\/)+$/.test(locale.path)) throw new Error(`Invalid locale path: ${locale.path}`)
		if (codes.has(locale.code.toLowerCase()) || paths.has(locale.path)) throw new Error(`Duplicate locale: ${locale.code}`)
		codes.add(locale.code.toLowerCase()); paths.add(locale.path)
		if (!['ltr', 'rtl'].includes(locale.dir) || !locale.label?.trim()) throw new Error(`Missing direction or native label: ${locale.code}`)
		await access(resolve(localeRoot, 'messages', `${locale.code}.json`))
		if (locale.enabled) {
			if (locale.parent && !registry.locales.some(parent => parent.code === locale.parent && parent.enabled)) throw new Error(`${locale.code}: parent language must be enabled`)
			catalogue.createTranslator(locale.code, {directory:resolve(localeRoot, 'messages'), locales:registry.locales})
		}
		const entry = `source${locale.path}index.pug`
		await access(resolve(projectRoot, entry))
		if (locale.enabled && !packageData.targets.web.source.includes(entry)) throw new Error(`${locale.code}: missing web entry ${entry}`)
		if (!locale.enabled && packageData.targets.web.source.includes(entry)) throw new Error(`${locale.code}: draft locale is included in the web build`)
	}
	if (!registry.locales.some(locale => locale.code === registry.defaultLocale && locale.enabled)) throw new Error('Default locale must be enabled')
	return registry.locales.filter(locale => locale.enabled)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	const locales = await checkLocales()
	console.log(`Locale catalogues and Pug entries valid: ${locales.map(locale => locale.code).join(', ')}`)
}
