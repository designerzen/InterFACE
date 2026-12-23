import { createOnDemandCache } from '../source/pwa/on-demand-cache.js'

const scope = 'https://interface.place/'
const entries = [{ url:'raccoon head.1a2b.glb', revision:'aaa' }, { url:'@litertjs/litert_wasm_compat_internal.wasm', revision:'bbb' }]

test('on-demand files are keyed by revision, whatever their query', async () => {
	const cache = createOnDemandCache(entries, scope)
	const url = `${scope}@litertjs/litert_wasm_compat_internal.wasm`
	expect(cache.matches(`${url}?v=1.5.0`)).toBe(true)
	expect(cache.matches(`${scope}raccoon%20head.1a2b.glb`)).toBe(true)
	expect(cache.matches(`${scope}app.html`)).toBe(false)
	expect(cache.matches(`https://elsewhere.test/@litertjs/litert_wasm_compat_internal.wasm`)).toBe(false)
	expect(await cache.plugin.cacheKeyWillBeUsed({ request:{ url:`${url}?v=1.5.0` } })).toBe(`${url}?__REVISION__=bbb`)
})

test('activation removes only files the new release changed', async () => {
	const cache = createOnDemandCache(entries, scope)
	const kept = { url:`${scope}raccoon%20head.1a2b.glb?__REVISION__=aaa` }
	const old = { url:`${scope}@litertjs/litert_wasm_compat_internal.wasm?__REVISION__=old` }
	const store = { keys:async () => [kept, old], delete:jest.fn() }
	await cache.removeOutdated(store)
	expect(store.delete.mock.calls).toEqual([[old]])
})
