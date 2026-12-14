import { fetchJSON } from "../utils/fetch.js"

export const ENSEMBLE_PRESETS_URL = "./assets/ensemble-presets.json"

const ensemblePresetsCache = new Map()

export const getEnsemblePresetInstruments = (preset, quantityOfPeople=1) => {
	const voicing = preset?.voicings?.[quantityOfPeople]
	if (voicing)
	{
		return voicing
	}
	const availableCounts = Object.keys(preset?.voicings ?? {})
		.map(count => Number.parseInt(count, 10))
		.filter(Number.isFinite)
		.sort((a,b) => a - b)
	const nearestCount = availableCounts.find(count => count >= quantityOfPeople) ?? availableCounts.at(-1)
	return preset?.voicings?.[nearestCount] ?? preset?.instruments ?? []
}

export const loadEnsembleInstrumentPresets = async (url=ENSEMBLE_PRESETS_URL) => {
	const cached = ensemblePresetsCache.get(url)
	if (cached)
	{
		return cached
	}
	const loadPromise = fetchJSON(url).then(data => {
		const presets = Array.isArray(data?.presets) ? data.presets : []
		const valid = presets.filter(preset => preset?.id && preset?.title && preset?.voicings)
		if (!valid.length && ensemblePresetsCache.get(url) === loadPromise)
		{
			ensemblePresetsCache.delete(url)
		}
		return valid
	}).catch(error => {
		if (ensemblePresetsCache.get(url) === loadPromise)
		{
			ensemblePresetsCache.delete(url)
		}
		throw error
	})
	ensemblePresetsCache.set(url, loadPromise)
	return loadPromise
}
