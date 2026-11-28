const fs = require('node:fs')
const path = require('node:path')
const registry = require('./registry.json')

const getLocale = code => {
	const locale = registry.locales.find(locale => locale.code === code)
	if (!locale) throw new Error(`Unknown locale: ${code}`)
	return locale
}
const readMessages = (code, directory) => {
	const messages = JSON.parse(fs.readFileSync(path.join(directory, `${code}.json`), 'utf8'))
	for (const [key, value] of Object.entries(messages)) {
		if (typeof value !== 'string' || !value.trim()) throw new Error(`${code}: message ${key} must be non-empty text`)
	}
	return messages
}
const messagesDirectory = path.join(__dirname, 'messages')
const resolveMessages = (code, { directory = messagesDirectory, locales = registry.locales } = {}, ancestors = []) => {
	if (ancestors.includes(code)) throw new Error(`Circular locale inheritance: ${[...ancestors, code].join(' -> ')}`)
	const locale = locales.find(locale => locale.code === code)
	if (!locale) throw new Error(`Unknown locale: ${code}`)
	const inherited = locale.parent ? resolveMessages(locale.parent, {directory, locales}, [...ancestors, code]) : {}
	return { ...inherited, ...readMessages(code, directory) }
}
const createTranslator = (code, options = {}) => {
	const messages = resolveMessages(code, options)
	const base = readMessages(registry.defaultLocale, options.directory ?? messagesDirectory)
	for (const key of Object.keys(base)) {
		if (!Object.hasOwn(messages, key)) throw new Error(`${code}: missing message ${key}`)
		const placeholders = text => [...text.matchAll(/\{([a-zA-Z][\w]*)\}/g)].map(match => match[1]).sort().join(',')
		if (placeholders(base[key]) !== placeholders(messages[key])) throw new Error(`${code}: mismatched placeholders in ${key}`)
	}
	return (key, values = {}) => {
		if (!Object.hasOwn(messages, key)) throw new Error(`${code}: unknown message ${key}`)
		return messages[key].replace(/\{([a-zA-Z][\w]*)\}/g, (_, name) => {
			if (!Object.hasOwn(values, name)) throw new Error(`${code}: missing parameter ${name} for ${key}`)
			return String(values[name])
		})
	}
}

module.exports = { getLocale, createTranslator, resolveMessages, messagesDirectory }
