import { parse as parseHTML, serialize } from 'parse5'
import { parse } from 'node-html-parser'

export const getHTMLResourceReferences = (html, fromUrl) => {
	const page = parse(serialize(parseHTML(html)))
	const origin = 'https://photosynth.invalid'
	const documentURL = new URL(fromUrl, `${origin}/`)
	const base = new URL(page.querySelector('base[href]')?.getAttribute('href') ?? documentURL.href, documentURL)
	const references = new Set()
	for (const element of page.querySelectorAll('[src], [href], [poster]')) {
		for (const attribute of ['src', 'href', 'poster']) {
			const value = element.getAttribute(attribute)
			if (!value || value.startsWith('#')) continue
			const resource = new URL(value, base)
			if (resource.origin === origin) references.add(resource.pathname)
		}
	}
	return [...references]
}
