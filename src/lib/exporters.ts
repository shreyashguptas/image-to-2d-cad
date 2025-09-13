import DrawingCtor from "dxf-writer";
import type { Polyline } from "./vectorize";
import { extrudeLinear } from "@jscad/modeling/src/operations/extrusions";
import { union } from "@jscad/modeling/src/operations/booleans";
import { fromPoints } from "@jscad/modeling/src/geometries/path2";
import { serialize as serializeStl } from "@jscad/stl-serializer";

// dxf-writer has no types; define a minimal interface we rely on
interface MinimalDrawing {
	setUnits(unit: string): void;
	drawPolyline(points: number[][], closed?: boolean): void;
	toDxfString(): string;
}

function filterValid(polylines: Polyline[]): Polyline[] {
	return polylines.filter((line) => line.length >= 3);
}

export function polylinesToDxf(polylines: Polyline[], options?: { scale?: number }): string {
	const scale = options?.scale ?? 1;
	const Drawing = DrawingCtor as unknown as { new (): MinimalDrawing };
	const d = new Drawing();
	d.setUnits("Millimeters");
	for (const line of filterValid(polylines)) {
		const pts = line.map((p) => [p.x * scale, p.y * scale]);
		d.drawPolyline(pts, true);
	}
	return d.toDxfString();
}

function extrudeManyUnknown(height: number, shapes: unknown[]): unknown {
	const extrude = extrudeLinear as unknown as (options: { height: number }, ...objects: unknown[]) => unknown;
	return extrude({ height }, ...shapes);
}

function unionManyUnknown(items: unknown[]): unknown {
	const fn = union as unknown as (...args: unknown[]) => unknown;
	return fn(...items);
}

export function polylinesToStl(
	polylines: Polyline[],
	options?: { scale?: number; height?: number }
): Blob {
	const scale = options?.scale ?? 1;
	const height = options?.height ?? 2; // 2mm thick by default
	const valid = filterValid(polylines);
	if (valid.length === 0) throw new Error("No valid outline to export");
	const paths = valid.map((line) => fromPoints({ closed: true }, line.map((p) => [p.x * scale, p.y * scale])));
	const extruded = Array.isArray(paths) ? extrudeManyUnknown(height, paths) : extrudeManyUnknown(height, [paths]);
	const solid = Array.isArray(extruded) ? unionManyUnknown(extruded) : extruded;
	const raw = serializeStl({ binary: true }, solid as unknown) as unknown as Uint8Array[];
	const total = raw.reduce((sum, part) => sum + part.byteLength, 0);
	const out = new Uint8Array(total);
	let offset = 0;
	for (const part of raw) {
		out.set(part, offset);
		offset += part.byteLength;
	}
	return new Blob([out], { type: "application/sla" });
}


