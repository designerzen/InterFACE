export interface HeadPoseResult {
	headYawRadians: number;
	headPitchRadians: number;
	headRollRadians: number;
	yaw: number;
	pitch: number;
	roll: number;
	rotationMatrix: number[];
	source: "matrix" | "landmarks" | "fallback";
}

export declare const extractRotationMatrix3: (matrix: any) => number[] | null;
export declare const multiplyTransposeRotation3: (a: number[], b: number[]) => number[];
export declare const extractEulerFromRotationMatrix3: (r: number[], flipHorizontally?: boolean) => {
	headYawRadians: number;
	headPitchRadians: number;
	headRollRadians: number;
	yaw: number;
	pitch: number;
	roll: number;
};
export declare const extractHeadPoseFromMatrix: (matrix: any, flipHorizontally?: boolean) => HeadPoseResult | null;
export declare const estimateHeadPoseFromLandmarks: (
	landmarks: Array<{ x: number; y: number; z?: number }> | null,
	flipHorizontally?: boolean,
	frameSize?: { width?: number; height?: number } | null
) => HeadPoseResult | null;
export declare const solveHeadPose: (context?: {
	landmarks?: Array<{ x: number; y: number; z?: number }> | null;
	matrix?: any;
	flipHorizontally?: boolean;
	frameSize?: { width?: number; height?: number } | null;
}) => HeadPoseResult;
