import { mkdir, readFile, writeFile, access } from 'node:fs/promises'
import { resolve, dirname, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import catalogue from '../source/locales/catalogue.cjs'

export const scaffoldLocale = async (options, projectRoot = resolve(import.meta.dirname, '..')) => {
	if (!options.code) throw new Error('Supply --code, for example --code fr --name Français')
	const code = Intl.getCanonicalLocales(options.code)[0]
	if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(code)) throw new Error('Use a language tag such as fr, fr-CA, or zh-Hant')
	const registryPath = resolve(projectRoot, 'source/locales/registry.json')
	const packagePath = resolve(projectRoot, 'package.json')
	const registry = JSON.parse(await readFile(registryPath, 'utf8'))
	const packageData = JSON.parse(await readFile(packagePath, 'utf8'))
	let locale = registry.locales.find(locale => locale.code === code)
	if (options.enable) {
		if (!locale) throw new Error(`Scaffold ${code} before enabling it`)
		if (locale.parent && !registry.locales.some(parent => parent.code === locale.parent && parent.enabled)) throw new Error('Enable the parent language first')
		catalogue.createTranslator(code, {directory:resolve(projectRoot, 'source/locales/messages'), locales:registry.locales})
		await access(resolve(projectRoot, `source${locale.path}index.pug`))
		locale.enabled = true
		const entry = `source${locale.path}index.pug`
		if (!packageData.targets.web.source.includes(entry)) packageData.targets.web.source.push(entry)
		await writeFile(packagePath, JSON.stringify(packageData, null, '\t') + '\n')
	} else {
		if (locale) throw new Error(`${code} already exists; its files were not changed`)
		if (!options.name?.trim()) throw new Error('Supply the native language label using --name')
		if (options.dir && !['ltr', 'rtl'].includes(options.dir)) throw new Error('--dir must be ltr or rtl')
		const parent = options.parent ?? (code.includes('-') && registry.locales.find(locale => locale.code === code.split('-')[0])?.code) ?? undefined
		if (parent && !registry.locales.some(locale => locale.code === parent)) throw new Error(`Unknown parent locale: ${parent}`)
		locale = {code, path:`/${code.toLowerCase().replaceAll('-', '/')}/`, label:options.name.trim(), dir:options.dir ?? 'ltr', ...(parent ? {parent} : {}), enabled:false}
		const entryPath = resolve(projectRoot, `source${locale.path}index.pug`)
		const messagesPath = resolve(projectRoot, `source/locales/messages/${code}.json`)
		await mkdir(dirname(entryPath), {recursive:true})
		const base = parent ? {} : JSON.parse(await readFile(resolve(projectRoot, 'source/locales/messages/en.json'), 'utf8'))
		const parentTemplate = relative(dirname(entryPath), resolve(projectRoot, 'source/index.pug')).replaceAll('\\', '/')
		await writeFile(messagesPath, JSON.stringify(base, null, 2) + '\n', {flag:'wx'})
		await writeFile(entryPath, `extends ${parentTemplate}\n\nblock locale\n\t- var localeCode = '${code}'\n`, {flag:'wx'})
		registry.locales.push(locale)
	}
	await writeFile(registryPath, JSON.stringify(registry, null, 2) + '\n')
	return locale
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	const {values} = parseArgs({options:{code:{type:'string'}, name:{type:'string'}, dir:{type:'string'}, parent:{type:'string'}, enable:{type:'boolean'}}})
	const locale = await scaffoldLocale(values)
	console.log(locale.enabled ? `${locale.code} enabled for the next static build.` : `${locale.code} scaffolded as a draft. Translate its catalogue, then run pnpm locale:enable --code ${locale.code}.`)
}
