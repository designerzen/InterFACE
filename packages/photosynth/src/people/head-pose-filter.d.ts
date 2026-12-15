export declare class OneEuroFilter {
	minCutoff: number;
	beta: number;
	dCutoff: number;
	maxGapMs: number;
	constructor(options?: {
		minCutoff?: number;
		beta?: number;
		dCutoff?: number;
		maxGapMs?: number;
	});
	reset(): this;
	filter(value: number, timeMs: number): number;
}

export default class HeadPoseTracker {
	constructor(options?: Record<string, any>);
	readonly isCalibrated: boolean;
	readonly neutralOffsetDegrees: { yaw: number; pitch: number; roll: number };
	resetFilters(): this;
	invalidate(): this;
	clearCalibration(): this;
	reset(): this;
	calibrate(prediction: Record<string, any> | null | undefined): boolean;
	update(prediction: Record<string, any> | null | undefined, timeMs: number, options?: { filter?: boolean; inPlace?: boolean }): any;
}
