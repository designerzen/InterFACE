const { Transformer } = require('@parcel/plugin')
const pug = require('pug')
const { parse } = require('node-html-parser')
const { resolve, dirname, join } = require('node:path')
const fs = require('node:fs')

const sourceRoot = resolve(__dirname, '../source')
const localeRoot = join(sourceRoot, 'locales')
const isExternal = value => /^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(value)

// Inherited templates use source-root resource paths. Nested locale entries
// must resolve those same source files before Parcel bundles them.
module.exports = new Transformer({
	async loadConfig({config}) {
		return (await config.getConfig(['.pugrc.js']))?.contents ?? {}
	},
	async transform({asset, config}) {
		const render = pug.compile(await asset.getCode(), {
			...config, basedir:sourceRoot, filename:asset.filePath, compileDebug:false,
		})
		for (const file of render.dependencies) asset.invalidateOnFileChange(file)
		for (const file of ['registry.json', 'catalogue.cjs']) asset.invalidateOnFileChange(join(localeRoot, file))
		for (const file of fs.readdirSync(join(localeRoot, 'messages'))) {
			if (file.endsWith('.json')) asset.invalidateOnFileChange(join(localeRoot, 'messages', file))
		}
		asset.invalidateOnFileCreate({glob:join(localeRoot, 'messages/*.json').replaceAll('\\', '/')})
		const html = render(config.locals)
		if (dirname(asset.filePath) === sourceRoot) {
			asset.setCode(html)
		} else {
			const page = parse(html)
			for (const element of page.querySelectorAll('[src], [href], [poster]')) {
				for (const attribute of ['src', 'href', 'poster']) {
					const value = element.getAttribute(attribute)
					if (!value || isExternal(value)) continue
					element.setAttribute(attribute, `/source/${value.replace(/^\.\//, '')}`)
				}
			}
			for (const meta of page.querySelectorAll('meta[content]')) {
				const value = meta.getAttribute('content')
				if (/^\.\//.test(value)) meta.setAttribute('content', `/source/${value.slice(2)}`)
			}
			// Inline module imports also retain their source-root context.
			for (const script of page.querySelectorAll('script[type="module"]:not([src])')) {
				script.set_content(script.rawText.replace(/(\b(?:from\s*|import\s*\(\s*))(["'])\.\//g, '$1$2/source/'))
			}
			asset.setCode(page.toString())
		}
		asset.type = 'html'
		return [asset]
	},
})
