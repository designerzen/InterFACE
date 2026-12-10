import { schedulePercussionVibrato, schedulePercussionNoise } from './percussion-articulation.js'
import { createPercussionSources } from './percussion-sources.js';
import { ZERO } from '../audio-constants.js';
import { chokeGains } from '../synthesizers';
import { DEFAULT_ELECTRONIC_PERCUSSION_OPTIONS } from './electronic-percussion-presets.js';
export * from './electronic-percussion-presets.js';
const noiseBuffers = new WeakMap();
const getNoise = context => {
	let b = noiseBuffers.get(context);
	if (b) return b;
	b = context.createBuffer(1, context.sampleRate, context.sampleRate);
	const d = b.getChannelData(0);
	for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
	noiseBuffers.set(context, b);
	return b;
};
/** Wide exponential oscillator sweep with a configurable electronic attack. */
export const createElectronicPercussion = (context, output) => {
	let main = context.createOscillator(),
		overtone = context.createOscillator(),
		noise = context.createBufferSource(),
		mainGain = context.createGain(),
		overtoneGain = context.createGain(),
		noiseGain = context.createGain(),
		filter = context.createBiquadFilter();
	noise.buffer = getNoise(context);
	noise.loop = true;
	filter.type = 'bandpass';
	main.connect(mainGain);
	overtone.connect(overtoneGain);
	noise.connect(filter);
	filter.connect(noiseGain);
	mainGain.connect(output);
	overtoneGain.connect(output);
	noiseGain.connect(output);
	const sources = createPercussionSources(context, [main, overtone, noise], [[mainGain], [overtoneGain], [filter]]);
	const voice = (hitOptions = DEFAULT_ELECTRONIC_PERCUSSION_OPTIONS) => {
		const o = {
				...DEFAULT_ELECTRONIC_PERCUSSION_OPTIONS,
				...hitOptions
			},
			time = Math.max(context.currentTime, o.triggerAt > 0 ? o.triggerAt : context.currentTime + ZERO),
			end = time + Math.max(.05, o.length),
			attack = Math.min(end, time + o.attack),
			peak = Math.max(ZERO, o.velocity * o.outputGain);
		main.type = o.waveform;
		overtone.type = o.overtoneType ?? o.waveform;
		[main, overtone, noise] = sources.start(time, end);
		for (const [osc, ratio] of [[main, 1], [overtone, o.overtoneRatio]]) {
			osc.frequency.cancelScheduledValues(time);
			osc.frequency.setValueAtTime(Math.max(20, o.startFrequency * ratio), time);
			osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.endFrequency * ratio), Math.min(end, time + (o.pitchDecay ?? o.length)));
		}
		schedulePercussionVibrato(main.detune, o, time, end);
		schedulePercussionVibrato(overtone.detune, o, time, end);
		filter.frequency.setValueAtTime(o.noiseFrequency, time);
		filter.Q.setValueAtTime(1.3, time);
		for (const [gain, level] of [[mainGain.gain, 1], [overtoneGain.gain, o.overtoneLevel]]) {
			gain.cancelScheduledValues(time);
			gain.setValueAtTime(ZERO, time);
			gain.exponentialRampToValueAtTime(Math.max(ZERO, peak * level), attack);
			gain.exponentialRampToValueAtTime(ZERO, gain === overtoneGain.gain ? Math.max(attack, time + (end - time) * (o.overtoneDecay ?? 1)) : end);
		}
		schedulePercussionNoise(noiseGain.gain, peak * o.noiseLevel, time, Math.min(end, time + (o.noiseDecay ?? .08)), Math.min(o.attack, .002));
		return o;
	};
	voice.cancel = () => {
		sources.stop();
		const now = context.currentTime;
		for (const g of [mainGain.gain, overtoneGain.gain, noiseGain.gain]) {
			g.cancelScheduledValues(now);
			g.setValueAtTime(ZERO, now);
		}
	};
	voice.choke = (duration, at) => {
		sources.stop(Math.max(.001, duration ?? .005), at);
		chokeGains(context, [mainGain.gain, overtoneGain.gain, noiseGain.gain], duration, at);
	};
	return voice;
};
