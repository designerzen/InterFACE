import { cancelPercussionAutomation, partialDecay, percussionFrequency } from './percussion-articulation.js'
import { createPercussionSources } from './percussion-sources.js';
import { ZERO } from '../audio-constants.js';
import { chokeGains } from '../synthesizers';
import { DEFAULT_CHIME_OPTIONS } from './chime-presets.js';
export * from './chime-presets.js';

/** Staggered inharmonic modal bank for star and wind chimes. */
export const createChime = (context, output, random = Math.random) => {
	const filter = context.createBiquadFilter();
	let oscillators = DEFAULT_CHIME_OPTIONS.partialRatios.map(() => context.createOscillator()),
		gains = oscillators.map(() => context.createGain());
	filter.type = 'highpass';
	oscillators.forEach((osc, i) => {
		osc.type = 'sine';
		osc.connect(gains[i]);
		gains[i].connect(filter);
	});
	filter.connect(output);
	const sources = createPercussionSources(context, oscillators, gains.map(gain => [gain]));
	const voice = (hitOptions = DEFAULT_CHIME_OPTIONS) => {
		const o = {
			...DEFAULT_CHIME_OPTIONS,
			...hitOptions
		};
		const time = Math.max(context.currentTime, o.triggerAt > 0 ? o.triggerAt : context.currentTime + ZERO),
			peak = Math.max(ZERO, o.velocity * o.outputGain);
		filter.frequency.setValueAtTime(Math.max(20, o.highpass), time);
		let stopAt = time;
		for (let i = 0; i < gains.length; i++) stopAt = Math.max(stopAt, time + i * o.stagger + Math.max(o.partialDecayRatios ? .02 : .08, o.length * partialDecay(o, i, 1 - i * .09)));
		oscillators = sources.start(time, stopAt);
		oscillators.forEach((osc, i) => {
			const cents = (random() * 2 - 1) * o.pitchVariation,
				ratio = (o.partialRatios[i] ?? 1) * 2 ** (cents / 1200),
				start = time + i * o.stagger,
				end = start + Math.max(o.partialDecayRatios ? .02 : .08, o.length * partialDecay(o, i, 1 - i * .09)),
				gain = gains[i].gain;
			osc.frequency.setValueAtTime(percussionFrequency(context, o.frequency * ratio), start);
			cancelPercussionAutomation(gain, time);
			gain.setValueAtTime(ZERO, time);
			gain.setValueAtTime(ZERO, start);
			gain.exponentialRampToValueAtTime(Math.max(ZERO, peak * (o.frequency * ratio >= context.sampleRate * 0.45 ? 0 : (o.partialLevels[i] ?? 0))), Math.min(end, start + o.attack));
			gain.exponentialRampToValueAtTime(ZERO, end);
		});
		return o;
	};
	voice.cancel = () => {
		sources.stop();
		const now = context.currentTime;
		for (const g of gains.map(item => item.gain)) {
			g.cancelScheduledValues(now);
			g.setValueAtTime(ZERO, now);
		}
	};
	voice.choke = (duration, at) => {
		sources.stop(Math.max(.001, duration ?? .005), at);
		chokeGains(context, gains.map(item => item.gain), duration, at);
	};
	return voice;
};
