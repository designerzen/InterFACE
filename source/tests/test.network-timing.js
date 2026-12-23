import { AudioTimer } from 'netronome'
import { setupNetworkTiming } from '../dom/ui.network-timing.js'
const context = new AudioContext()
const clock = new AudioTimer(context)
const samples = []
const state = { set(key, value) { const url = new URL(location.href); url.searchParams.set(key, value); history.replaceState(null, '', url) } }
const timing = setupNetworkTiming(clock, state, transport => {
	document.getElementById('tempo-input-text').value = transport.bpm
	document.getElementById('tempo-swing-range').value = transport.swing
	document.getElementById('tempo-swing-output').value = `${Math.round(transport.swing * 100)}%`
})
clock.setCallback(event => {
	if (event.divisionsElapsed !== 0) return
	const at = event.scheduledContextTimeSeconds ?? context.currentTime + .02
	if (clock.networkTimingActive) samples.push({ position: clock.totalBarsElapsed, timestamp: performance.timeOrigin + clock.audioToPerformanceTimeMs(at), bpm: clock.BPM })
	if (samples.length > 200) samples.shift()
	document.getElementById('test-position').textContent = `Beat ${clock.totalBarsElapsed} · ${clock.BPM.toFixed(1)} BPM`
	if (!document.getElementById('audible').checked) return
	const tone = context.createOscillator(), gain = context.createGain()
	gain.gain.setValueAtTime(.08, at); gain.gain.exponentialRampToValueAtTime(.001, at + .04)
	tone.connect(gain).connect(context.destination); tone.start(at); tone.stop(at + .05)
	tone.onended = () => { tone.disconnect(); gain.disconnect() }
})
document.getElementById('enable-audio').onclick = async () => { await context.resume(); await clock.startTimer(); await timing.autoJoin() }
document.getElementById('tempo-input-text').onchange = event => { timing.tempoClock.BPM = Number(event.target.value) }
document.getElementById('tempo-swing-range').oninput = event => { timing.tempoClock.swing = Number(event.target.value) }
window.timingTest = { clock, timing, samples, context }
