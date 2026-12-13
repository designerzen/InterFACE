import { createMoodPresetSelector, getEmoticonMood, MOOD_NEUTRAL, MOOD_PRESETS } from '../source/visual/mood-presets.js'
import { EMOJI_ANGRY, EMOJI_CRYING, EMOJI_NEUTRAL, EMOJI_SMILING_GRIN, EMOJI_SMILING_SLIGHTLY } from '../source/models/emoji.js'
import { getMTVMode, MTV_MODES } from '../source/visual/visualiser-modes.js'

const face = emoticon => ({ emoticon, dead:false })

test('expressions map to moods and unknown faces stay neutral', () => {
	expect(getEmoticonMood(EMOJI_SMILING_GRIN)).toBe('joyful')
	expect(getEmoticonMood(EMOJI_SMILING_SLIGHTLY)).toBe('calm')
	expect(getEmoticonMood(EMOJI_ANGRY)).toBe('tense')
	expect(getEmoticonMood(EMOJI_CRYING)).toBe('sad')
	expect(getEmoticonMood(EMOJI_NEUTRAL)).toBe(MOOD_NEUTRAL)
	expect(getEmoticonMood(undefined)).toBe(MOOD_NEUTRAL)
})

test('a mood must hold before the preset changes, so passing expressions do not flicker', () => {
	const selector = createMoodPresetSelector({ holdTime:2000 })
	expect(selector.update([face(EMOJI_SMILING_GRIN)], 0)).toBe(MOOD_PRESETS[MOOD_NEUTRAL])
	expect(selector.update([face(EMOJI_SMILING_GRIN)], 1999)).toBe(MOOD_PRESETS[MOOD_NEUTRAL])
	// a brief frown restarts the wait
	selector.update([face(EMOJI_CRYING)], 2100)
	expect(selector.update([face(EMOJI_SMILING_GRIN)], 2200)).toBe(MOOD_PRESETS[MOOD_NEUTRAL])
	expect(selector.update([face(EMOJI_SMILING_GRIN)], 4200)).toBe(MOOD_PRESETS.joyful)
	expect(selector.mood).toBe('joyful')
})

test('the mood most people share wins, ignoring neutral and departed faces', () => {
	const selector = createMoodPresetSelector({ holdTime:0 })
	const people = [face(EMOJI_ANGRY), face(EMOJI_CRYING), face(EMOJI_CRYING), face(EMOJI_NEUTRAL), face(EMOJI_NEUTRAL), { emoticon:EMOJI_ANGRY, dead:true }]
	expect(selector.update(people, 0)).toBe(MOOD_PRESETS.sad)
	expect(selector.update([], 10)).toBe(MOOD_PRESETS[MOOD_NEUTRAL])
})

test('Mood Ring is an MTV effect with its own presets', () => {
	const mode = getMTVMode(true, 'butterchurn-mood')
	expect(mode.mood).toBe(true)
	const fixed = new Set(MTV_MODES.filter(other => other !== mode).map(other => other.preset))
	const moods = Object.values(MOOD_PRESETS)
	expect(new Set(moods).size).toBe(moods.length)
	for (const preset of moods) expect(fixed.has(preset)).toBe(false)
})
