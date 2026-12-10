import { resolveAudioLatencyHint, AUDIO_LATENCY_STABLE_SECONDS } from '../source/audio/audio-latency.js'
import { createAudioGlitchMonitor, readAudioGlitches } from '../source/audio/audio-glitches.js'

test('audioLatency accepts browser names, stable, or seconds and falls back to playback', () => {
	expect(resolveAudioLatencyHint('interactive')).toBe('interactive')
	expect(resolveAudioLatencyHint('balanced')).toBe('balanced')
	expect(resolveAudioLatencyHint('stable')).toBe(AUDIO_LATENCY_STABLE_SECONDS)
	expect(resolveAudioLatencyHint('0.08')).toBe(0.08)
	expect(resolveAudioLatencyHint(5)).toBe(0.5)
	expect(resolveAudioLatencyHint(undefined)).toBe('playback')
	expect(resolveAudioLatencyHint('')).toBe('playback')
	expect(resolveAudioLatencyHint('loud')).toBe('playback')
	expect(resolveAudioLatencyHint(-1)).toBe('playback')
	expect(resolveAudioLatencyHint(true)).toBe('playback')
})

test('underruns are read from playoutStats or the older playbackStats', () => {
	expect(readAudioGlitches({playoutStats:{fallbackFramesEvents:3, fallbackFramesDuration:12}})).toEqual({events:3, durationMs:12})
	expect(readAudioGlitches({playbackStats:{underrunEvents:2, underrunDuration:0.5}})).toEqual({events:2, durationMs:500})
	expect(readAudioGlitches({playbackStats:{fallbackFramesEvents:1, fallbackFramesDuration:0.25}})).toEqual({events:1, durationMs:250})
	expect(readAudioGlitches({})).toBeNull()
})

test('the monitor counts only new underruns and recovers after a quiet period', () => {
	let time = 0
	const context = {playoutStats:{fallbackFramesEvents:4, fallbackFramesDuration:0}}
	const monitor = createAudioGlitchMonitor(context, {now:() => time, quietPeriod:1000})
	expect(monitor.supported).toBe(true)
	expect(monitor.update()).toBe(false)
	context.playoutStats = {fallbackFramesEvents:6, fallbackFramesDuration:5}
	time = 100
	expect(monitor.update()).toBe(true)
	expect(monitor.underruns).toBe(2)
	time = 1200
	expect(monitor.update()).toBe(false)
	expect(createAudioGlitchMonitor({}).supported).toBe(false)
})
