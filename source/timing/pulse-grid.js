/**
 * A pulse grid places musical steps by counting clock pulses rather than by
 * adding up durations, so playback cannot drift from an external clock whose
 * tempo is only ever an estimate.
 *
 * @typedef {Object} PulseGrid
 * @property {Number} pulse Position of the pulse that has just arrived
 * @property {Number} pulseDuration Seconds between pulses
 * @property {Number} pulsesPerBeat
 */

// A step this late is still worth playing. Transport start always is: its first
// step falls on the very pulse that announces it.
export const PULSE_GRID_LATE_SECONDS = 0.05
export const PULSE_GRID_SAFETY_SECONDS = 0.003

/** Audio time of `target`, measured from the pulse that sounds at `tickAt` */
export const getPulseTime = (grid, tickAt, target) => tickAt + (target - grid.pulse) * grid.pulseDuration

/** First beat boundary that falls on or after a pulse position */
export const getBeatPulseFrom = (grid, pulse=grid.pulse) =>
	Math.ceil(pulse / grid.pulsesPerBeat - 1e-6) * grid.pulsesPerBeat

/** Where a sequence joins the grid without repeating what it already scheduled */
export const getJoiningPulse = (grid, tickAt, scheduledUntil) => {
	const pulsesAhead = Number.isFinite(scheduledUntil)
		? Math.max(0, (scheduledUntil - tickAt) / grid.pulseDuration)
		: 0
	return getBeatPulseFrom(grid, grid.pulse + pulsesAhead)
}

/** The position counter was moved from under a sequence, so it has to join again */
export const hasLostPulseGrid = (grid, nextPulse, stepPulses) =>
	nextPulse - grid.pulse > grid.pulsesPerBeat * 2 + stepPulses
