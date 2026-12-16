import { cancelPercussionAutomation, partialDecay, percussionFrequency } from './percussion-articulation.js'
import { createPercussionSources } from './percussion-sources.js';
import { ZERO } from '../audio-constants.js';
import { getShortNoiseBuffer } from './percussion-noise.js';
import { chokeGains } from '../synthesizers';
import { DEFAULT_JINGLE_OPTIONS } from './jingle-presets.js';
export * from './jingle-presets.js';
/** Small detuned metal plates plus shell/seed noise for tambourines and chekeres. */
export const createJingle = (context, output) => {
	const oscillators = Array.from({ length:5 }, () => context.createOscillator()),
		oscGains = oscillators.map(() => context.createGain()),
		noise = context.createBufferSource(),
		filter = context.createBiquadFilter(),
		highpass = context.createBiquadFilter(),
		noiseGain = context.createGain();
	filter.type = 'bandpass';
	highpass.type = 'highpass';
	noise.buffer = getShortNoiseBuffer(context);
	noise.loop = true;
	oscillators.forEach((osc, i) => {
		osc.type = i % 2 ? 'square' : 'triangle';
		osc.connect(oscGains[i]);
		oscGains[i].connect(highpass);
	});
	noise.connect(filter);
	filter.connect(noiseGain);
	noiseGain.connect(highpass);
	highpass.connect(output);
	const sources = createPercussionSources(context, [...oscillators, noise], oscGains.map(gain => [gain]).concat([[filter]]));
	const voice = (hitOptions = DEFAULT_JINGLE_OPTIONS) => {
		const o = {
				...DEFAULT_JINGLE_OPTIONS,
				...hitOptions
			},
			time = Math.max(context.currentTime, o.triggerAt > 0 ? o.triggerAt : context.currentTime + ZERO),
			end = time + Math.max(.04, o.length),
			peak = Math.max(ZERO, o.velocity * o.outputGain);
		const nodes = sources.start(time, end);
		filter.frequency.setValueAtTime(o.bandpass, time);
		filter.Q.setValueAtTime(o.bandpassQ, time);
		highpass.frequency.setValueAtTime(o.highpass, time);
		nodes.forEach((osc, i) => {
			if (i >= oscGains.length) return;
			osc.type = o.waveforms?.[i] ?? o.waveform ?? (i % 2 ? 'square' : 'triangle');
			osc.frequency.setValueAtTime(percussionFrequency(context, o.frequencies[i] ?? o.frequencies[0]), time);
			const gain = oscGains[i].gain,
				level = o.levels[i] ?? 0;
			cancelPercussionAutomation(gain, time);
			gain.setValueAtTime(ZERO, time);
			const modeEnd = time + (end - time) * partialDecay(o, i, 1 - i * .03);
			// Repeated collisions re-excite the plates; the shell mode dies sooner.
			const offsets = o.collisionOffsets ?? [0];
			for (let collision=0; collision<offsets.length; collision++) {
				const at = Math.min(modeEnd, time + offsets[collision]);
				if (at >= modeEnd) break;
				const next = Math.min(modeEnd, time + (offsets[collision + 1] ?? o.length));
				if (next <= at) continue;
				const hitPeak = Math.max(ZERO, peak * level * (1 - collision / (offsets.length + 1)));
				const hitAttack = Math.min((next - at) * .35, Math.max(0, o.attack ?? 0));
				if (collision === 0 && at > time) gain.setValueAtTime(ZERO, at);
				if (hitAttack > .0005) {
					gain.exponentialRampToValueAtTime(hitPeak, at + hitAttack);
				} else {
					gain.setValueAtTime(hitPeak, at);
				}
				gain.exponentialRampToValueAtTime(ZERO, next);
			}
		});
		const noiseEnd = time + (end - time) * (o.noiseLengthRatio ?? 1);
		const noisePeak = Math.max(ZERO, peak * o.noiseLevel);
		const noiseAttack = Math.min((noiseEnd - time) * .35, Math.max(0, o.attack ?? 0));
		cancelPercussionAutomation(noiseGain.gain, time);
		noiseGain.gain.setValueAtTime(ZERO, time);
		if (noiseAttack > .0005) {
			noiseGain.gain.exponentialRampToValueAtTime(noisePeak, time + noiseAttack);
		} else {
			noiseGain.gain.setValueAtTime(noisePeak, time);
		}
		noiseGain.gain.exponentialRampToValueAtTime(ZERO, noiseEnd);
		return o;
	};
	voice.cancel = () => {
		sources.stop();
		const now = context.currentTime;
		for (const g of [...oscGains.map(item => item.gain), noiseGain.gain]) {
			g.cancelScheduledValues(now);
			g.setValueAtTime(ZERO, now);
		}
	};
	voice.choke = (duration, at) => {
		sources.stop(Math.max(.001, duration ?? .005), at);
		chokeGains(context, [...oscGains.map(item => item.gain), noiseGain.gain], duration, at);
	};
	return voice;
};
