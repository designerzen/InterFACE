export const PITCH_BEND_SEMITONES = 2

/**
 * Frequency multiplier for a pitch bend amount of -1 to 1 (0 is no bend)
 * @param {Number} amount
 * @returns {Number}
 */
export const pitchBendToRatio = amount => 2 ** (Math.max(-1, Math.min(1, amount)) * PITCH_BEND_SEMITONES / 12)
