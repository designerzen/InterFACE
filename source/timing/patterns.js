import { kickSequences, snareSequences, hatSequences } from './drum-patterns.js'
import {
	pattern,
	getKitSequence,
	playNextPart,
	getBeatTriggerTime,
} from 'audiobus/timing/patterns.ts'

export { pattern, getKitSequence, playNextPart, getBeatTriggerTime }

export const kickSequence = pattern(kickSequences[0])
export const snareSequence = pattern(snareSequences[0])
export const hatSequence = pattern(hatSequences[0])

export const createPattern = () => {}
export const factory = (bars = 16) => new Array(bars * 4).fill(0)
export const combinePatternWithInstrument = (seq, instrument) => (options, triggerAt) =>
	playNextPart(seq, instrument, options, triggerAt)
