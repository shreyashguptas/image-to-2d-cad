export function getGrayscale(canvas: HTMLCanvasElement): { gray: Float32Array; width: number; height: number } {
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("Canvas 2D context not available");
	const { width, height } = canvas;
	const { data } = ctx.getImageData(0, 0, width, height);
	const gray = new Float32Array(width * height);
	for (let i = 0, j = 0; i < data.length; i += 4, j++) {
		const r = data[i];
		const g = data[i + 1];
		const b = data[i + 2];
		const a = data[i + 3];
		if (a < 8) {
			gray[j] = 255; // treat background as white
			continue;
		}
		gray[j] = 0.299 * r + 0.587 * g + 0.114 * b;
	}
	return { gray, width, height };
}

// Simple three-pass box blur as a fast Gaussian approximation
export function boxBlur(gray: Float32Array, width: number, height: number, radius = 2, passes = 3): Float32Array {
	let src = gray;
	for (let p = 0; p < passes; p++) {
		src = boxBlur1D(src, width, height, radius, true);
		src = boxBlur1D(src, width, height, radius, false);
	}
	return src;
}

function boxBlur1D(src: Float32Array, width: number, height: number, radius: number, horizontal: boolean): Float32Array {
	const out = new Float32Array(width * height);
	const len = horizontal ? width : height;
	const pass = horizontal ? height : width;
	const window = radius * 2 + 1;
	for (let p = 0; p < pass; p++) {
		let sum = 0;
		for (let i = -radius; i <= radius; i++) {
			const idx = horizontal ? clampIndex(i, 0, len - 1) + p * width : p + clampIndex(i, 0, len - 1) * width;
			sum += src[idx];
		}
		for (let x = 0; x < len; x++) {
			const writeIdx = horizontal ? p * width + x : x * width + p;
			out[writeIdx] = sum / window;
			const removeI = x - radius;
			const addI = x + radius + 1;
			const removeIdx = horizontal ? clampIndex(removeI, 0, len - 1) + p * width : p + clampIndex(removeI, 0, len - 1) * width;
			const addIdx = horizontal ? clampIndex(addI, 0, len - 1) + p * width : p + clampIndex(addI, 0, len - 1) * width;
			sum += src[addIdx] - src[removeIdx];
		}
	}
	return out;
}

function clampIndex(i: number, min: number, max: number): number {
	if (i < min) return min;
	if (i > max) return max;
	return i;
}

export function sobelMagnitude(gray: Float32Array, width: number, height: number): Float32Array {
	const out = new Float32Array(width * height);
	const gxKernel = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
	const gyKernel = [-1, -2, -1, 0, 0, 0, 1, 2, 1];
	for (let y = 1; y < height - 1; y++) {
		for (let x = 1; x < width - 1; x++) {
			let gx = 0;
			let gy = 0;
			let k = 0;
			for (let ky = -1; ky <= 1; ky++) {
				for (let kx = -1; kx <= 1; kx++) {
					const idx = (y + ky) * width + (x + kx);
					const v = gray[idx];
					gx += v * gxKernel[k];
					gy += v * gyKernel[k];
					k++;
				}
			}
			out[y * width + x] = Math.hypot(gx, gy);
		}
	}
	return out;
}

export function thresholdByPercentile(values: Float32Array, percentile: number): number {
	const arr = Array.from(values);
	arr.sort((a, b) => a - b);
	const idx = Math.max(0, Math.min(arr.length - 1, Math.floor((1 - percentile) * arr.length)));
	return arr[idx];
}

export function binaryFrom(values: Float32Array, width: number, height: number, threshold: number): Uint8Array {
	const out = new Uint8Array(width * height);
	for (let i = 0; i < out.length; i++) out[i] = values[i] >= threshold ? 1 : 0;
	return out;
}

export function dilate(mask: Uint8Array, width: number, height: number, iterations = 1): Uint8Array {
	let src = mask;
	for (let it = 0; it < iterations; it++) {
		const out = new Uint8Array(width * height);
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				let on = 0;
				for (let dy = -1; dy <= 1 && on === 0; dy++) {
					for (let dx = -1; dx <= 1 && on === 0; dx++) {
						const nx = x + dx, ny = y + dy;
						if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
						on = src[ny * width + nx] === 1 ? 1 : on;
					}
				}
				out[y * width + x] = on ? 1 : 0;
			}
		}
		src = out;
	}
	return src;
}

export function erode(mask: Uint8Array, width: number, height: number, iterations = 1): Uint8Array {
    let src = mask;
    for (let it = 0; it < iterations; it++) {
        const out = new Uint8Array(width * height);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                let allOn = 1;
                for (let dy = -1; dy <= 1 && allOn === 1; dy++) {
                    for (let dx = -1; dx <= 1 && allOn === 1; dx++) {
                        const nx = x + dx, ny = y + dy;
                        if (nx < 0 || ny < 0 || nx >= width || ny >= height) { allOn = 0; break; }
                        if (src[ny * width + nx] === 0) allOn = 0;
                    }
                }
                out[y * width + x] = allOn ? 1 : 0;
            }
        }
        src = out;
    }
    return src;
}

export function closeMask(mask: Uint8Array, width: number, height: number, iterations = 1): Uint8Array {
    const d = dilate(mask, width, height, iterations);
    return erode(d, width, height, iterations);
}

export function edgeMaskFromAlpha(alpha: Uint8ClampedArray, width: number, height: number, alphaThreshold = 8, thickness = 2): Uint8Array {
	const out = new Uint8Array(width * height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const idx = y * width + x;
			if (alpha[idx] <= alphaThreshold) continue;
			let boundary = false;
			// 4-neighborhood
			if (x > 0 && alpha[idx - 1] <= alphaThreshold) boundary = true;
			else if (x < width - 1 && alpha[idx + 1] <= alphaThreshold) boundary = true;
			else if (y > 0 && alpha[idx - width] <= alphaThreshold) boundary = true;
			else if (y < height - 1 && alpha[idx + width] <= alphaThreshold) boundary = true;
			out[idx] = boundary ? 1 : out[idx];
		}
	}
	return dilate(out, width, height, thickness);
}

export function unionMasks(a: Uint8Array, b: Uint8Array): Uint8Array {
	if (a.length !== b.length) throw new Error("Mask sizes differ");
	const out = new Uint8Array(a.length);
	for (let i = 0; i < a.length; i++) out[i] = a[i] || b[i] ? 1 : 0;
	return out;
}


