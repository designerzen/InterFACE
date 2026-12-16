// Original voicings informed by these primary sources; the names describe
// synthesis approaches and materials, not measured hardware replicas.
// Roland TR-808 Service Notes (1981), voicing block diagram and pp. 9-10:
// https://el34world.com/charts/Schematics/files/Roland/Roland_tr_808_service_manual.pdf
// Werner / Abel / Smith, bass drum (DAFx 2014) and cymbal (ICMC/SMC 2014):
// https://pureadmin.qub.ac.uk/ws/portalfiles/portal/124500900/dafx14_kurt_james_werner_a_physically_informed_ci.pdf
// https://pureadmin.qub.ac.uk/ws/portalfiles/portal/125044847/tr_808_cymbal_a_physically_informed_circuit_bendable_digital.pdf
// Cook's PhISEM collision/resonance model (STK implementation):
// https://github.com/thestk/stk/blob/master/src/Shakers.cpp
// Marogna / Avanzini / Bank, membrane tension (DAFx 2010):
// https://home.mit.bme.hu/~bank/publist/dafx10drum.pdf

// Frequencies of the six Schmitt-trigger oscillators from the cymbal paper,
// Fig. 2 / section 3. Web Audio square oscillators approximate their pulses.
const metalRatios = [205.3, 369.6, 304.4, 522.7, 800, 540].map(frequency => frequency / 205.3)

export const KICK_VOICE_VARIANTS = [
		{ name:'Bridged-T Sigh Kick', bodyType:'sine', triStart:150, triEnd:49.5, sineStart:145, sineEnd:49.5, pitchSighRatio:1.12, pitchSighTime:0.008, pitchDecay:0.16, bodyLengthRatio:0.12, bodyGain:0.22, subGain:0.66, length:0.65, sustain:0.45, decay:0.045, release:0.45 },
		{ name:'Damped Felt Kick', triStart:720, triEnd:72, sineStart:135, sineApex:92, sineSustain:62, sineEnd:48, bodyLengthRatio:0.055, bodyGain:0.3, subGain:0.7, pitchDecay:0.035, length:0.22, decay:0.025, sustain:0.24, release:0.15 },
		{ name:'Hard Beater Kick', triStart:1850, triEnd:150, sineStart:180, sineApex:105, sineSustain:65, sineEnd:54, bodyLengthRatio:0.035, bodyGain:0.42, bodySustain:0.03, subGain:0.68, pitchDecay:0.027, length:0.28, sustain:0.32, release:0.21 },
		{ name:'Low Resonator Kick', bodyType:'sine', triStart:98, triEnd:42, sineStart:112, sineEnd:41, pitchSighRatio:1.06, pitchSighTime:0.014, pitchDecay:0.25, bodyLengthRatio:0.22, bodyGain:0.2, subGain:0.72, length:1.1, decay:0.055, sustain:0.38, release:0.9 },
	]

export const SNARE_VOICE_VARIANTS = [
		{ name:'Twin Resonator Snare', type:'sine', triStart:188, triEnd:176, shellRatio:1.86, bodyLength:0.16, shellLength:0.11, bodyPitchDecay:0.018, wireDelay:0.002, noiseLevel:0.5, crackLevel:0.4, crunchMix:0.03, length:0.28, outputGain:0.6 },
		{ name:'Maple Centre Snare', triStart:224, triEnd:155, shellRatio:1.59, shellLevel:0.22, bodyLength:0.17, shellLength:0.08, wireDelay:0.003, wireAttack:0.0015, noiseLevel:0.62, bandpassStart:1950, bandpassEnd:4400, length:0.31, outputGain:0.56 },
		{ name:'Dry Wire Snare', type:'sine', triStart:218, triEnd:168, bodyLength:0.07, shellLength:0.045, noiseLevel:0.48, crackLevel:0.75, crackLength:0.009, wireDelay:0.001, highpassEnd:1300, length:0.14, crunchMix:0.05, outputGain:0.58 },
		{ name:'Soft Brush Swish Snare', type:'sine', triStart:165, triEnd:145, bodyLevel:0.13, shellLevel:0.04, crackLevel:0.035, noiseLevel:0.7, wireAttack:0.032, bandpassStart:1250, bandpassEnd:3600, highpassStart:650, highpassEnd:420, crunchMix:0, length:0.48, outputGain:0.48 },
	]

export const TOM_VOICE_VARIANTS = [
		{ name:'Membrane Floor Tom', bodyType:'sine', ringType:'sine', sineStart:165, sineApex:125, sineSustain:106, sineEnd:96, triStart:252, triEnd:151, pitchDecay:0.12, ringLengthRatio:0.42, bodyLengthRatio:1, ringGain:0.42, length:0.64, sustain:0.4, outputGain:0.48 },
		{ name:'Coated Rack Tom', bodyType:'sine', ringType:'triangle', sineStart:315, sineApex:245, sineSustain:210, sineEnd:195, triStart:460, triEnd:307, pitchDecay:0.055, ringLengthRatio:0.32, ringGain:0.28, length:0.34, sustain:0.32 },
		{ name:'Bridged-T Concert Tom', bodyType:'sine', ringType:'sine', sineStart:290, sineEnd:144, triStart:330, triEnd:229, pitchSighRatio:1.08, pitchSighTime:0.008, pitchDecay:0.15, ringLengthRatio:0.54, ringGain:0.35, length:0.47, sustain:0.46 },
		{ name:'Muted Timbale Shell', bodyType:'sine', ringType:'triangle', sineStart:650, sineApex:570, sineSustain:495, sineEnd:460, triStart:1080, triEnd:790, pitchDecay:0.025, ringGain:0.5, ringLengthRatio:0.52, length:0.15, sustain:0.18, outputGain:0.44 },
	]

export const CLAP_VOICE_VARIANTS = [
		{ name:'Dual Envelope Circuit Clap', burstOffsets:[0,0.01,0.021,0.033], burstDecay:0.006, burstFloor:0.035, bandpass:1220, tailBandpass:900, tailDelay:0.018, tailLevel:0.26, length:0.32, noiseLevel:0.64 },
		{ name:'Small Room Handclap', burstOffsets:[0,0.007,0.019], burstDecay:0.005, bandpass:1850, highpass:750, tailBandpass:1450, tailDelay:0.011, tailLevel:0.17, length:0.21, noiseLevel:0.58 },
		{ name:'Loose Ensemble Clap', burstOffsets:[0,0.013,0.029,0.047,0.063], burstDecay:0.008, bandpass:1500, tailBandpass:1080, tailDelay:0.025, tailLevel:0.28, length:0.42, noiseLevel:0.58 },
		{ name:'Dry Knuckle Snap', burstOffsets:[0,0.004], burstDecay:0.0028, bandpass:2450, bandpassQ:1.3, highpass:1150, tailBandpass:1750, tailDelay:0.004, tailLevel:0.07, length:0.08, noiseLevel:0.62 },
	]

export const CLACK_VOICE_VARIANTS = [
		{ name:'Rosewood Claves', waveform:'sine', ratios:[2450,3890], partialLevels:[1,0.32], partialDecayRatios:[1,0.4], bandpass:2800, highpass:400, bandpassQ:0.8, length:0.09, outputGain:0.5 },
		{ name:'Hollow Woodblock', waveform:'sine', ratios:[820,1520], partialLevels:[0.85,0.48], partialDecayRatios:[1,0.58], bandpass:1400, highpass:260, bandpassQ:1.6, length:0.16, outputGain:0.56 },
		{ name:'Resonant Cross Stick', waveform:'triangle', ratios:[1720,2640], partialLevels:[0.86,0.35], partialDecayRatios:[1,0.32], bandpass:2100, highpass:650, bandpassQ:1.1, length:0.075, outputGain:0.55 },
		{ name:'Dry Castanet Pair', waveform:'triangle', ratios:[2900,4370], partialLevels:[0.8,0.38], partialDecayRatios:[1,0.28], bandpass:3400, highpass:1100, bandpassQ:0.7, length:0.048, outputGain:0.5 },
	]

export const COWBELL_VOICE_VARIANTS = [
		{ name:'Schmitt Pair Cowbell', ratios:[540,800], waveforms:['square','square'], partialLevels:[0.7,0.5], partialDecayRatios:[1,0.65], bandpass:2350, q:1.4, attack:0.001, decay:0.032, sustain:0.45, filterSweep:0.84, length:0.37, outputGain:0.32 },
		{ name:'Damped Mambo Bell', ratios:[485,738], waveforms:['triangle','sine'], partialLevels:[0.86,0.35], partialDecayRatios:[1,0.4], bandpass:1920, q:2.2, attack:0.001, sustain:0.32, length:0.22, outputGain:0.38 },
		{ name:'Thin Steel Agogo', ratios:[880,1355], waveforms:['sine','triangle'], partialLevels:[0.72,0.38], partialDecayRatios:[1,0.7], bandpass:3100, q:1.8, attack:0.001, sustain:0.4, length:0.48, outputGain:0.34 },
		{ name:'Large Low Bell', ratios:[318,491], waveforms:['triangle','sine'], partialLevels:[0.85,0.3], partialDecayRatios:[1,0.36], bandpass:1350, q:1.6, attack:0.002, sustain:0.35, length:0.65, outputGain:0.38 },
	]

export const CLOSED_HIHAT_VOICE_VARIANTS = [
		{ name:'Schmitt Bank Closed Hihat', fundamental:205.3, ratios:metalRatios, type:'square', bandpass:7100, highpass:5200, lowpass:12500, lowpassEnd:8200, metallicGain:0.32, length:0.07, attack:0.0005, decay:0.018, sustain:0.2, release:0.025 },
		{ name:'Paper Thin Closed Hihat', fundamental:192, ratios:metalRatios, type:'square', bandpass:8400, highpass:6700, lowpass:13200, lowpassEnd:8600, metallicGain:0.26, noiseGain:0.045, length:0.055, attack:0.0006, decay:0.012, sustain:0.16, release:0.018 },
		{ name:'Dark Felt Closed Hihat', fundamental:175, ratios:metalRatios, type:'triangle', bandpass:5500, highpass:3600, lowpass:8200, lowpassEnd:5200, metallicGain:0.42, noiseGain:0.035, noiseLowpass:7600, length:0.085, decay:0.02, sustain:0.18, release:0.035 },
		{ name:'Loose Pedal Closed Hihat', fundamental:210, ratios:metalRatios, type:'square', bandpass:6700, highpass:4600, lowpass:10800, lowpassEnd:6400, metallicGain:0.3, noiseGain:0.075, length:0.12, attack:0.001, decay:0.025, sustain:0.24, release:0.05 },
	]

export const OPEN_HIHAT_VOICE_VARIANTS = [
		{ name:'Schmitt Bank Open Hihat', fundamental:205.3, ratios:metalRatios, type:'square', bandpass:7100, highpass:4700, lowpass:12800, lowpassEnd:7200, metallicGain:0.28, length:0.48, attack:0.0005, decay:0.055, sustain:0.25, release:0.28 },
		{ name:'Paper Thin Open Hihat', fundamental:192, ratios:metalRatios, type:'square', bandpass:8400, highpass:6100, lowpass:13500, lowpassEnd:7800, metallicGain:0.23, noiseGain:0.065, length:0.34, attack:0.001, decay:0.045, sustain:0.22, release:0.2 },
		{ name:'Dark Felt Open Hihat', fundamental:175, ratios:metalRatios, type:'triangle', bandpass:5500, highpass:3300, lowpass:9200, lowpassEnd:5000, metallicGain:0.36, noiseGain:0.045, length:0.42, attack:0.001, decay:0.05, sustain:0.24, release:0.25 },
		{ name:'Loose Pedal Open Hihat', fundamental:210, ratios:metalRatios, type:'square', bandpass:6700, highpass:4100, lowpass:11200, lowpassEnd:6200, metallicGain:0.27, noiseGain:0.08, length:0.58, attack:0.002, decay:0.065, sustain:0.28, release:0.34 },
	]

export const CYMBAL_VOICE_VARIANTS = [
		{ name:'Hammered Bronze Crash', cymbal:true, type:'sine', fundamental:44, ratios:[2,3.13,4.42,5.71,7.05,8.63], modeFamilies:[2.3,5.1,11.27,19.43], modeDecays:[2.8,4.3,7,11], bandpass:6800, highpass:2800, lowpass:12600, metallicGain:0.25, noiseGain:0.18, noiseAttack:0.018, noiseDecay:0.42, length:1.65, attack:0.002, decay:0.12, sustain:0.4, release:0.95 },
		{ name:'Dry Bell Tip Ride', cymbal:true, type:'sine', fundamental:62, ratios:[2,2.83,3.91,5.37,6.6,8.19], modeFamilies:[2.3,5.1,9.7,15.2], modeDecays:[2.2,4.6,8,13], bandpass:5400, highpass:2100, lowpass:10400, metallicGain:0.29, noiseGain:0.045, length:1.05, attack:0.001, decay:0.04, sustain:0.25, release:0.64 },
		{ name:'Small Brass Splash', cymbal:true, type:'triangle', fundamental:76, ratios:[2,3.17,4.29,5.61,7.16,8.39], modeDecays:[4,6,9,15], bandpass:7900, highpass:3800, lowpass:13900, metallicGain:0.22, noiseGain:0.16, length:0.48, attack:0.001, decay:0.04, sustain:0.3, release:0.3 },
		{ name:'Trash Edge China', cymbal:true, type:'square', fundamental:38, ratios:[2,2.71,4.53,5.89,7.23,9.17], modeDecays:[3,5,8,14], bandpass:4900, highpass:1800, lowpass:11600, metallicGain:0.18, noiseGain:0.25, noiseAttack:0.008, noiseDecay:0.3, length:1.2, attack:0.001, decay:0.08, sustain:0.36, release:0.76 },
		{ name:'Muted Cymbal Stack', cymbal:true, type:'square', fundamental:58, ratios:[2,3.31,4.77,5.93,7.41,8.87], modeDecays:[6,9,13,18], bandpass:6200, highpass:3100, lowpass:9800, metallicGain:0.2, noiseGain:0.17, length:0.22, attack:0.001, decay:0.025, sustain:0.18, release:0.12 },
		{ name:'Soft Mallet Cymbal', cymbal:true, type:'sine', fundamental:40, ratios:[2,3.13,4.42,5.71,7.05,8.63], modeDecays:[2.1,3.7,6,10], bandpass:5200, highpass:1500, lowpass:9200, metallicGain:0.19, noiseGain:0.06, noiseAttack:0.12, noiseDecay:0.6, length:2, attack:0.14, decay:0.25, sustain:0.4, release:1.2 },
	]

export const CONGA_VOICE_VARIANTS = [
		{ name:'Skin Low Conga', frequency:164, pitchBend:1.22, overtoneRatio:1.593, overtoneLevel:0.27, overtoneDecay:0.46, tensionAmount:0.06, noiseLevel:0.1, noiseDecay:0.022, length:0.46, outputGain:0.58, articulation:'low' },
		{ name:'Palm Low Conga', frequency:151, pitchBend:1.18, overtoneRatio:1.593, overtoneLevel:0.16, overtoneDecay:0.32, noiseLevel:0.19, noiseFrequency:1300, noiseDecay:0.018, length:0.28, sustain:0.25, outputGain:0.6, articulation:'low' },
		{ name:'Skin High Conga', frequency:238, pitchBend:1.25, overtoneRatio:1.593, overtoneLevel:0.28, overtoneDecay:0.48, tensionAmount:0.08, noiseLevel:0.13, noiseDecay:0.024, length:0.3, outputGain:0.57, articulation:'high' },
		{ name:'Open Slap Conga', frequency:268, pitchBend:1.4, overtoneRatio:2.136, overtoneLevel:0.42, overtoneDecay:0.3, noiseLevel:0.36, noiseFrequency:3800, noiseDecay:0.017, length:0.21, sustain:0.18, outputGain:0.52, articulation:'high' },
		{ name:'Heel Muted Conga', frequency:212, pitchBend:1.16, overtoneRatio:1.593, overtoneLevel:0.16, overtoneDecay:0.28, noiseLevel:0.24, noiseFrequency:1900, noiseDecay:0.015, length:0.09, sustain:0.08, outputGain:0.52, articulation:'mute' },
		{ name:'Finger Muted Conga', frequency:295, pitchBend:1.2, overtoneRatio:2.136, overtoneLevel:0.32, overtoneDecay:0.34, noiseLevel:0.33, noiseFrequency:4300, noiseDecay:0.011, length:0.075, sustain:0.1, outputGain:0.48, articulation:'mute' },
	]

export const BONGO_VOICE_VARIANTS = [
		{ name:'Wood Shell Low Bongo', frequency:310, pitchBend:1.23, overtoneRatio:1.593, overtoneLevel:0.33, overtoneDecay:0.5, tensionAmount:0.05, noiseLevel:0.16, noiseDecay:0.02, length:0.23, outputGain:0.56, articulation:'low' },
		{ name:'Finger Pad Low Bongo', frequency:285, pitchBend:1.17, overtoneRatio:1.593, overtoneLevel:0.2, overtoneDecay:0.38, noiseLevel:0.12, noiseFrequency:2100, noiseDecay:0.018, length:0.16, outputGain:0.55, articulation:'low' },
		{ name:'Rim Slap High Bongo', frequency:510, pitchBend:1.3, overtoneRatio:2.136, overtoneLevel:0.44, overtoneDecay:0.34, tensionAmount:0.06, noiseLevel:0.32, noiseFrequency:4900, noiseDecay:0.012, length:0.12, sustain:0.18, outputGain:0.48, articulation:'high' },
		{ name:'Skin High Bongo', frequency:442, pitchBend:1.22, overtoneRatio:1.593, overtoneLevel:0.3, overtoneDecay:0.48, noiseLevel:0.18, noiseFrequency:3300, noiseDecay:0.018, length:0.19, outputGain:0.54, articulation:'high' },
	]

export const SHAKER_VOICE_VARIANTS = [
		{ name:'Fine Sand Shaker', collisionDensity:2.4, collisionDecay:0.6, grainSize:0.6, fineLevel:0.94, coarseLevel:0.06, bandpass:6800, highpass:2300, length:0.16, outputGain:0.14, articulation:'cabasa' },
		{ name:'Wood Seed Cabasa', collisionDensity:1.6, collisionDecay:0.85, grainSize:1.4, fineLevel:0.38, coarseLevel:0.62, seedFrequency:2850, bodyFrequency:940, bodyLevel:0.07, bandpass:4700, length:0.2, outputGain:0.14, articulation:'cabasa' },
		{ name:'Sparse Gourd Maracas', collisionDensity:0.45, collisionDecay:1.5, grainSize:1.8, fineLevel:0.34, coarseLevel:0.66, seedFrequency:3100, bodyFrequency:780, bodyLevel:0.1, bandpass:4200, length:0.14, outputGain:0.16, articulation:'maracas' },
		{ name:'Bright Seed Maracas', collisionDensity:0.8, collisionDecay:0.7, grainSize:0.8, fineLevel:0.72, coarseLevel:0.28, seedFrequency:4200, bandpass:6200, highpass:2200, length:0.09, outputGain:0.15, articulation:'maracas' },
		{ name:'Long Rainstick Shake', collisionDensity:2.6, collisionDecay:1.4, grainSize:1.3, fineLevel:0.6, coarseLevel:0.4, length:0.48, attack:0.075, decay:0.15, release:0.16, bandpass:3600, highpass:900, outputGain:0.15 },
		{ name:'Short Rice Egg', collisionDensity:1.8, collisionDecay:0.55, grainSize:0.55, fineLevel:0.86, coarseLevel:0.14, length:0.085, attack:0.008, decay:0.024, release:0.025, bandpass:5400, outputGain:0.14 },
	]

export const TRIANGLE_VOICE_VARIANTS = [
		{ name:'Thin Steel Triangle', frequency:3680, partialRatios:[1,1.47,2.09,2.78,3.69], partialLevels:[0.75,0.55,0.31,0.2,0.1], partialDecayRatios:[0.95,0.8,0.63,0.48,0.34], highpass:2400, length:0.72, outputGain:0.037, reverb:0.15, articulation:'open' },
		{ name:'Large Orchestral Triangle', frequency:2450, partialRatios:[1,1.43,2.17,2.92,3.83], partialLevels:[0.8,0.6,0.35,0.23,0.12], partialDecayRatios:[1,0.88,0.71,0.5,0.36], highpass:1600, length:0.95, outputGain:0.039, reverb:0.19, articulation:'open' },
		{ name:'Finger Choked Triangle', frequency:3900, partialRatios:[1,1.47,2.09,2.78,3.69], partialDecayRatios:[0.8,0.63,0.46,0.35,0.25], highpass:2850, length:0.048, decay:0.008, sustain:0.015, outputGain:0.038, reverb:0.025, articulation:'mute' },
		{ name:'Soft Muted Triangle', frequency:2850, partialRatios:[1,1.43,2.17,2.92,3.83], partialDecayRatios:[0.9,0.7,0.5,0.35,0.25], highpass:2000, length:0.1, decay:0.015, sustain:0.025, outputGain:0.038, reverb:0.045, articulation:'mute' },
	]

export const JINGLE_VOICE_VARIANTS = [
		{ name:'Double Row Tambourine', frequencies:[2300,5600,8100,10400], levels:[0.14,0.7,0.52,0.22], partialDecayRatios:[0.28,1,0.78,0.5], collisionOffsets:[0,0.014,0.033], noiseLengthRatio:0.5, length:0.34, highpass:1300, outputGain:0.13 },
		{ name:'Dry Frame Tambourine', frequencies:[2100,4900,7200,9100], levels:[0.2,0.7,0.48,0.19], partialDecayRatios:[0.22,1,0.6,0.4], collisionOffsets:[0,0.009], noiseLengthRatio:0.4, length:0.17, noiseLevel:0.17, outputGain:0.14 },
		{ name:'Sleigh Bell Cluster', waveform:'sine', attack:0.006, frequencies:[4150,5650,6950,8600,10100], levels:[0.35,0.52,0.48,0.3,0.18], partialDecayRatios:[0.9,1,0.84,0.66,0.5], collisionOffsets:[0,0.019,0.042,0.064], length:0.28, highpass:3100, bandpass:7800, bandpassQ:1.3, noiseLevel:0.2, noiseLengthRatio:0.52, outputGain:0.065 },
		{ name:'Beaded Gourd Chekere', frequencies:[1200,2400,3900,5700], levels:[0.18,0.23,0.16,0.1], partialDecayRatios:[0.5,0.7,0.55,0.35], collisionOffsets:[0,0.018,0.045,0.072], length:0.32, noiseLevel:0.65, noiseLengthRatio:0.9, highpass:600, bandpass:3400, outputGain:0.17 },
	]

export const SCRAPE_VOICE_VARIANTS = [
		{ name:'Wood Guiro Forward', strokes:9, spacing:0.028, spacingCurve:0.22, strokeJitter:0.08, strokeDecay:0.009, bodyType:'sine', bodyFrequency:690, bodyLevel:0.13, bandpass:3200, bandpassQ:2.3, length:0.34, outputGain:0.26 },
		{ name:'Metal Reco Reco', strokes:14, spacing:0.018, spacingCurve:-0.18, strokeJitter:0.05, strokeDecay:0.006, bodyFrequency:1250, bodyLevel:0.12, bandpass:5800, bandpassQ:3.8, highpass:1450, length:0.33, outputGain:0.22 },
		{ name:'Loose Jawbone Rattle', strokes:13, spacing:0.022, spacingCurve:0.5, strokeJitter:0.22, strokeDecay:0.013, bodyType:'sine', bodyFrequency:460, bodyLevel:0.28, bandpass:2500, bandpassQ:4, length:0.48, outputGain:0.25 },
		{ name:'Short Ratchet Scrape', strokes:6, spacing:0.014, spacingCurve:0.3, strokeJitter:0.025, strokeDecay:0.005, bodyFrequency:920, bodyLevel:0.16, bandpass:3900, highpass:950, length:0.13, outputGain:0.24 },
	]

export const FRICTION_VOICE_VARIANTS = [
		{ name:'Bowed Low Cuica', startFrequency:155, endFrequency:290, overtoneRatio:1.593, overtoneLevel:0.18, frictionLengthRatio:0.75, vibratoDepth:24, vibratoRate:4.5, length:0.48, noiseLevel:0.12, noiseFrequency:1500, outputGain:0.28 },
		{ name:'Talking High Cuica', startFrequency:340, endFrequency:680, overtoneRatio:1.92, overtoneLevel:0.23, frictionLengthRatio:0.62, vibratoDepth:34, vibratoRate:7, length:0.28, noiseLevel:0.14, outputGain:0.25 },
		{ name:'Falling Friction Drum', startFrequency:480, endFrequency:165, overtoneRatio:1.593, overtoneLevel:0.17, frictionLengthRatio:0.85, vibratoDepth:18, vibratoRate:5, length:0.52, noiseLevel:0.15, noiseFrequency:1200, outputGain:0.28 },
		{ name:'Muted Stick Rub', startFrequency:280, endFrequency:370, overtoneRatio:2.136, overtoneLevel:0.12, frictionLengthRatio:0.65, vibratoDepth:10, vibratoRate:8, length:0.12, noiseLevel:0.25, noiseFrequency:2600, outputGain:0.24 },
	]

export const WHISTLE_VOICE_VARIANTS = [
		{ name:'Breathy Samba Whistle', startFrequency:1480, endFrequency:1800, secondRatio:1.004, breathLevel:0.17, breathAttack:0.03, vibratoDepth:15, vibratoRate:5.8, vibratoDelay:0.08, length:0.64, attack:0.035, outputGain:0.18 },
		{ name:'Pea Whistle Flutter', startFrequency:2100, endFrequency:2270, secondRatio:1.012, breathLevel:0.12, vibratoDepth:34, vibratoRate:13, vibratoDelay:0.03, length:0.38, attack:0.018, outputGain:0.16 },
		{ name:'Low Wooden Whistle', startFrequency:830, endFrequency:980, secondRatio:1.003, breathLevel:0.15, breathFrequency:3100, vibratoDepth:9, vibratoRate:4.5, length:0.52, attack:0.045, outputGain:0.2 },
		{ name:'Short Bird Chirp', startFrequency:2350, endFrequency:3460, secondRatio:1.007, breathLevel:0.055, vibratoDepth:18, vibratoRate:9, length:0.16, attack:0.012, outputGain:0.16 },
	]

export const CHIME_VOICE_VARIANTS = [
		{ name:'Bamboo Tube Chimes', frequency:520, partialRatios:[1,2.756,5.404,8.933,13.34], partialLevels:[0.7,0.38,0.2,0.1,0.04], partialDecayRatios:[1,0.65,0.38,0.24,0.15], stagger:0.027, highpass:280, length:0.6, pitchVariation:8, outputGain:0.14 },
		{ name:'Glass Bar Chimes', frequency:880, partialRatios:[1,2.756,5.404,8.933,13.34], partialLevels:[0.7,0.44,0.24,0.13,0.05], partialDecayRatios:[1,0.9,0.72,0.5,0.35], stagger:0.018, highpass:500, length:1.1, pitchVariation:5, outputGain:0.13 },
		{ name:'Small Temple Bells', frequency:640, partialRatios:[1,2,2.4,3,4.2], partialLevels:[0.65,0.45,0.4,0.24,0.16], partialDecayRatios:[1,0.8,0.95,0.6,0.45], stagger:0.008, highpass:350, length:1.25, pitchVariation:7, outputGain:0.14 },
		{ name:'Muted Aluminium Chimes', frequency:1160, partialRatios:[1,1.78,2.93,4.41,6.2], partialLevels:[0.6,0.32,0.2,0.12,0.06], partialDecayRatios:[1,0.7,0.5,0.3,0.2], stagger:0.01, highpass:800, length:0.3, pitchVariation:4, outputGain:0.14 },
	]

export const ELECTRONIC_VOICE_VARIANTS = [
		{ name:'Dual Envelope Synth Tom', startFrequency:680, endFrequency:95, pitchDecay:0.08, overtoneRatio:1.593, overtoneLevel:0.24, overtoneDecay:0.38, noiseDecay:0.016, noiseLevel:0.14, length:0.48, outputGain:0.32 },
		{ name:'Twin Oscillator Steel Zap', startFrequency:1250, endFrequency:420, pitchDecay:0.055, waveform:'sine', overtoneType:'triangle', overtoneRatio:1.414, overtoneLevel:0.32, overtoneDecay:0.65, noiseLevel:0.04, length:0.3, outputGain:0.26 },
		{ name:'Resonant Space Drop', startFrequency:1250, endFrequency:62, pitchDecay:0.19, waveform:'triangle', overtoneRatio:2.136, overtoneLevel:0.14, overtoneDecay:0.28, noiseDecay:0.022, noiseLevel:0.12, length:0.62, outputGain:0.28 },
		{ name:'Bowed Electronic Ping', startFrequency:370, endFrequency:560, pitchDecay:0.4, waveform:'sine', overtoneRatio:2.4, overtoneLevel:0.22, overtoneDecay:0.8, vibratoDepth:17, vibratoRate:6, noiseLevel:0.05, attack:0.055, length:0.56, outputGain:0.25 },
	]

