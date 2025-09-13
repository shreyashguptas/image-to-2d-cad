import { contours as d3Contours, ContourMultiPolygon } from "d3-contour";
import { boxBlur, sobelMagnitude, thresholdByPercentile, binaryFrom, dilate, unionMasks, getGrayscale, edgeMaskFromAlpha, closeMask, erode } from "./edges";
import simplify from "simplify-js";
import { logEvent } from "./logger";
import { xdogBinary } from "./sketch";

export type Point = { x: number; y: number };

export type VectorizeOptions = {
	width: number;
	height: number;
	alpha: Uint8ClampedArray; // alpha mask used for foreground
	gray?: Float32Array; // optional grayscale of the source image
	threshold?: number; // 0..255 alpha threshold
	simplifyTolerance?: number; // Douglas-Peucker tolerance in pixels
	minPerimeter?: number; // discard contours shorter than this (pixels)
};

export type Polyline = Point[];

export type VectorizeResult = {
	polylines: Polyline[];
};

function perimeterOf(points: Point[]): number {
	let p = 0;
	for (let i = 0; i < points.length; i++) {
		const a = points[i];
		const b = points[(i + 1) % points.length];
		p += Math.hypot(a.x - b.x, a.y - b.y);
	}
	return p;
}

function bboxOf(points: Point[]): { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number } {
	let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	for (const p of points) {
		if (p.x < minX) minX = p.x;
		if (p.y < minY) minY = p.y;
		if (p.x > maxX) maxX = p.x;
		if (p.y > maxY) maxY = p.y;
	}
	return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function centroidOf(points: Point[]): { x: number; y: number } {
	let sx = 0, sy = 0;
	for (const p of points) { sx += p.x; sy += p.y; }
	const n = Math.max(1, points.length);
	return { x: sx / n, y: sy / n };
}

// Extract outlines using marching squares of a binary mask built from alpha
export function vectorizeAlphaMask(options: VectorizeOptions): VectorizeResult {
	const { width, height, alpha, gray: providedGray, threshold = 8, simplifyTolerance = 1.5, minPerimeter = 200 } = options;

	// 1) Silhouette from alpha (outer boundary)
	// Clean up alpha -> binary mask using morphological closing
	const alphaBinaryU8 = new Uint8Array(width * height);
	for (let i = 0; i < alphaBinaryU8.length; i++) alphaBinaryU8[i] = alpha[i] > threshold ? 1 : 0;
	const closed = closeMask(alphaBinaryU8, width, height, 2);
	const alphaBinary = new Float64Array(closed.map((v) => v ? 1 : 0));
	const silhouette = marchContours(alphaBinary, width, height, 0.5, simplifyTolerance, minPerimeter, { keepBoundary: true, takeLargestOnly: true });

	// 2) Facial features via edge detection on the REAL grayscale guided by alpha
	const gray = providedGray ?? (() => {
		const tmp = document.createElement("canvas");
		tmp.width = width;
		tmp.height = height;
		const tctx = tmp.getContext("2d");
		if (!tctx) throw new Error("Canvas 2D context not available");
		// Fallback (should not happen in practice): this will not capture features well
		const imageData = tctx.createImageData(width, height);
		for (let i = 0; i < width * height; i++) {
			imageData.data[i * 4 + 0] = 255;
			imageData.data[i * 4 + 1] = 255;
			imageData.data[i * 4 + 2] = 255;
			imageData.data[i * 4 + 3] = alpha[i];
		}
		tctx.putImageData(imageData, 0, 0);
		return getGrayscale(tmp).gray;
	})();
	const blurred = boxBlur(gray, width, height, 1, 3);
	const mag = sobelMagnitude(blurred, width, height);
	// Compute percentile using only pixels inside alpha mask to avoid background dilution
	const insideValues: number[] = [];
	for (let i = 0; i < mag.length; i++) if (alpha[i] > threshold) insideValues.push(mag[i]);
	insideValues.sort((a, b) => a - b);
	const p = 0.83; // slightly lower to pick up eyes/nose/mouth
	const idx = Math.max(0, Math.min(insideValues.length - 1, Math.floor((1 - p) * insideValues.length)));
	const thr = insideValues.length ? insideValues[idx] : thresholdByPercentile(mag, 0.83);
	const edges = binaryFrom(mag, width, height, thr);
	// Restrict to interior of face to avoid hairline/neck; use a smaller erosion radius
	const erodeRadius = Math.max(2, Math.floor(Math.min(width, height) * 0.01));
	const interior = erode(closed, width, height, erodeRadius);
	const masked = new Uint8Array(width * height);
	for (let i = 0; i < masked.length; i++) masked[i] = edges[i] && interior[i] ? 1 : 0;
	// Thicken feature strokes more aggressively
	const thick1 = dilate(masked, width, height, 4);
	const thick = erode(thick1, width, height, 1);

	// Fuse with XDoG sketch map to encourage long, hand-drawn-like strokes
	const sketch = xdogBinary(gray, width, height, { radius: 2, k: 1.6, tau: 0.98, epsilon: -0.03, phi: 14, threshold: 0.48 });
	const sketchInterior = new Uint8Array(width * height);
	for (let i = 0; i < sketchInterior.length; i++) sketchInterior[i] = sketch[i] && interior[i] ? 1 : 0;
	const fused = new Uint8Array(width * height);
	for (let i = 0; i < fused.length; i++) fused[i] = (thick[i] || sketchInterior[i]) ? 1 : 0;
	// Close small gaps
	const fusedClosed = closeMask(fused, width, height, 2);

	let featureContours = marchContours(Float64Array.from(fusedClosed), width, height, 0.5, Math.max(0.8, simplifyTolerance - 0.8), 50, { keepBoundary: false, takeLargestOnly: false, maxContours: 200 });

	// Spatial filtering: keep contours whose centroid lies within a central face box
	const faceBox = silhouette[0]
		? bboxOf(silhouette[0])
		: { minX: 0, minY: 0, maxX: width, maxY: height, width, height } as { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
	const x0 = faceBox.minX + faceBox.width * 0.14;
	const x1 = faceBox.maxX - faceBox.width * 0.14;
	const y0 = faceBox.minY + faceBox.height * 0.10; // include brows/eyes
	const y1 = faceBox.maxY - faceBox.height * 0.23; // exclude neck/clothes
	const beforeFilterCount = featureContours.length;
	featureContours = featureContours.filter((line) => {
		const c = centroidOf(line);
		if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) return false;
		const per = perimeterOf(line);
		return per >= 35 && per <= (faceBox.width + faceBox.height) * 2.2;
	});

	const polylines = [
		...silhouette,
		...featureContours.slice(0, 50),
	];

	logEvent({
		name: "vectorize",
		step: "metrics",
		meta: {
			width,
			height,
			simplifyTolerance,
			threshold,
			silhouetteCount: silhouette.length,
			featureCountBefore: beforeFilterCount,
			featureCount: featureContours.length,
		},
	});
	return { polylines };
}

type MarchOptions = { keepBoundary?: boolean; takeLargestOnly?: boolean; maxContours?: number };

function marchContours(values: Float64Array, width: number, height: number, level: number, simplifyTolerance: number, minPerimeter: number, options?: MarchOptions): Point[][] {
	const generator = d3Contours().size([width, height]).thresholds([level]);
	const result = generator(values as unknown as number[]);
	const out: Point[][] = [];
	for (const contour of result as unknown as ContourMultiPolygon[]) {
		const multi = (contour.coordinates as unknown) as [number, number][][][];
		for (const polygon of multi) {
			for (const ring of polygon) {
				const rawPoints: Point[] = ring.map((p) => ({ x: p[0], y: p[1] }));
				const simplified = simplify(rawPoints, simplifyTolerance, true) as unknown as Point[];
				if (simplified.length > 2 && perimeterOf(simplified) >= minPerimeter) {
					// Drop any ring that touches the canvas boundary (likely the box outline)
					let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
					for (const p of simplified) {
						if (p.x < minX) minX = p.x;
						if (p.y < minY) minY = p.y;
						if (p.x > maxX) maxX = p.x;
						if (p.y > maxY) maxY = p.y;
					}
					const margin = 1;
					const touchesBoundary = minX <= margin || minY <= margin || maxX >= width - margin || maxY >= height - margin;
					if (!touchesBoundary || (options && options.keepBoundary)) out.push(simplified);
				}
			}
		}
	}
	out.sort((a, b) => perimeterOf(b) - perimeterOf(a));
	const limited = options && options.takeLargestOnly ? out.slice(0, 1) : (options && options.maxContours ? out.slice(0, options.maxContours) : out);
	return limited;
}


