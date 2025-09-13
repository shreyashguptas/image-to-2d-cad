"use client";

import React, { useRef, useState } from "react";
import { Stepper } from "@/components/Stepper";
import { ImageCropper } from "@/components/Cropper";
import { CroppedAreaPixels, cropCircleToBlob, drawImageToCanvas, getAlphaChannel, loadImageFromBlob } from "@/lib/canvas";
import { removeBackgroundFromBlob } from "@/lib/segmentation";
import { vectorizeAlphaMask } from "@/lib/vectorize";
import { polylinesToDxf, polylinesToStl } from "@/lib/exporters";
import { saveAs } from "file-saver";
import { logEvent, withTimer } from "@/lib/logger";
import { detectFaceFeatures } from "@/lib/landmarks";
import simplify from "simplify-js";

type StepKey = "upload" | "crop" | "remove" | "vector" | "export";

type PolyPoint = { x: number; y: number };

type StepDef = { key: StepKey; label: string };

export default function Home() {
	const [step, setStep] = useState<StepKey>("upload");
	const [originalFile, setOriginalFile] = useState<File | null>(null);
	const [previewUrl, setPreviewUrl] = useState<string | null>(null);
	const [cropArea, setCropArea] = useState<CroppedAreaPixels | null>(null);
	const [croppedBlob, setCroppedBlob] = useState<Blob | null>(null);
	const [segmentedBlob, setSegmentedBlob] = useState<Blob | null>(null);
	const [processing, setProcessing] = useState<boolean>(false);
	const [error, setError] = useState<string | null>(null);
	const [polylines, setPolylines] = useState<PolyPoint[][]>([]);
	const fileRef = useRef<HTMLInputElement | null>(null);

	const [vectorSize, setVectorSize] = useState<{ width: number; height: number } | null>(null);

	const steps: StepDef[] = [
		{ key: "upload", label: "Upload" },
		{ key: "crop", label: "Crop" },
		{ key: "remove", label: "Remove BG" },
		{ key: "vector", label: "Vectorize" },
		{ key: "export", label: "Export" },
	];

	const baseBtn = "inline-flex items-center justify-center rounded px-4 py-2 border transition active:scale-[0.98] disabled:opacity-50";
	const primaryBtn = baseBtn + " bg-foreground text-background";
	const secondaryBtn = baseBtn + " hover:bg-black/5 dark:hover:bg-white/10";

	const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;
		setOriginalFile(file);
		const url = URL.createObjectURL(file);
		setPreviewUrl(url);
		logEvent({ name: "upload", step: "upload", meta: { size: file.size, type: file.type } });
		setStep("crop");
	};

	const doCrop = async () => {
		if (!originalFile || !cropArea) return;
		setProcessing(true);
		setError(null);
		try {
			await withTimer("crop", "crop", async () => {
				const img = await loadImageFromBlob(originalFile);
				const blob = await cropCircleToBlob(img, cropArea, { outputMimeType: "image/png" });
				setCroppedBlob(blob);
			});
			setStep("remove");
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : "Crop failed";
			setError(msg);
		} finally {
			setProcessing(false);
		}
	};

	const doRemove = async () => {
		if (!croppedBlob) return;
		setProcessing(true);
		setError(null);
		try {
			await withTimer("removeBG", "remove", async () => {
				const { blob } = await removeBackgroundFromBlob(croppedBlob);
				setSegmentedBlob(blob);
			});
			setStep("vector");
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : "Background removal failed";
			setError(msg);
		} finally {
			setProcessing(false);
		}
	};

	const doVectorize = async () => {
		if (!segmentedBlob) return;
		setProcessing(true);
		setError(null);
		try {
			await withTimer("vectorize", "vector", async () => {
				const image = await createImageBitmap(segmentedBlob);
				const canvas = drawImageToCanvas(image);
				const alpha = getAlphaChannel(canvas);
				// Derive grayscale directly from the segmented canvas for stability when re-running
				const ctx = canvas.getContext("2d");
				if (!ctx) throw new Error("Canvas 2D context not available");
				const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
				const gray = new Float32Array(canvas.width * canvas.height);
				for (let i = 0, j = 0; i < data.length; i += 4, j++) {
					const r = data[i];
					const g = data[i + 1];
					const b = data[i + 2];
					gray[j] = 0.299 * r + 0.587 * g + 0.114 * b;
				}
				const { polylines: baseLines } = vectorizeAlphaMask({
					width: canvas.width,
					height: canvas.height,
					alpha,
					gray,
					threshold: 8,
					simplifyTolerance: 2,
				});
				const lines: PolyPoint[][] = [...baseLines];
				// Add landmark features (eyes, brows, nose, mouth) for a clean, minimal illustration
				const feats = await detectFaceFeatures(image);
				if (feats) {
					const scale = (p: { x: number; y: number }) => ({ x: p.x * canvas.width, y: p.y * canvas.height });
					const pushLine = (pts: { x: number; y: number }[]) => {
						if (pts.length < 2) return;
						const simp = simplify(pts.map(scale), 1.2, false) as unknown as PolyPoint[];
						if (simp.length >= 2) lines.push(simp);
					};
					feats.eyes.forEach(pushLine);
					feats.eyebrows.forEach(pushLine);
					pushLine(feats.nose);
					feats.mouth.forEach(pushLine);
				}
				setPolylines(lines);
				setVectorSize({ width: canvas.width, height: canvas.height });
			});
			setStep("export");
		} catch (e: unknown) {
			const msg = e instanceof Error ? e.message : "Vectorization failed";
			setError(msg);
		} finally {
			setProcessing(false);
		}
	};

	const downloadDxf = () => {
		if (polylines.length === 0) return;
		const dxf = polylinesToDxf(polylines, { scale: 1 });
		const blob = new Blob([dxf], { type: "application/dxf" });
		saveAs(blob, "outline.dxf");
		logEvent({ name: "export", step: "dxf", meta: { polylines: polylines.length } });
	};

	const downloadSvg = () => {
		if (!segmentedBlob || polylines.length === 0) return;
		// Build multi-path SVG without forcibly closing features
		const pathData = polylines
			.map((line) => `M ${line[0].x} ${line[0].y} ` + line.slice(1).map((p) => `L ${p.x} ${p.y}`).join(" "))
			.join(" ");
		// derive dimensions from the segmented bitmap for correct aspect
		const url = URL.createObjectURL(segmentedBlob);
		const img = new Image();
		img.onload = () => {
			const svg = `<?xml version=\"1.0\" encoding=\"UTF-8\"?><svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 ${img.width} ${img.height}\"><path d=\"${pathData}\" fill=\"none\" stroke=\"black\" stroke-width=\"1\"/></svg>`;
			const blob = new Blob([svg], { type: "image/svg+xml" });
			saveAs(blob, "outline.svg");
			URL.revokeObjectURL(url);
		};
		img.src = url;
		logEvent({ name: "export", step: "svg", meta: { polylines: polylines.length } });
	};

	const downloadStl = () => {
		if (polylines.length === 0) return;
		const blob = polylinesToStl(polylines, { scale: 1, height: 2 });
		saveAs(blob, "outline.stl");
		logEvent({ name: "export", step: "stl", meta: { polylines: polylines.length } });
	};

	return (
		<div className="min-h-screen p-6 sm:p-10">
			<div className="max-w-5xl mx-auto flex flex-col gap-6">
				<h1 className="text-2xl font-semibold">Image → 2D CAD Outline</h1>
				<Stepper<StepKey> steps={steps} current={step} onChange={(k) => setStep(k)} />

				{error ? (
					<div className="p-3 rounded border border-red-500/50 bg-red-500/10 text-red-600">{error}</div>
				) : null}

				{step === "upload" && (
					<div className="flex flex-col gap-3">
						<input ref={fileRef} className="hidden" type="file" accept="image/*" onChange={onFileChange} />
						<button
							onClick={() => fileRef.current?.click()}
							className={primaryBtn}
						>
							Choose File
						</button>
						<p className="text-sm opacity-70">Upload a clear, front-facing portrait.</p>
					</div>
				)}

				{step === "crop" && previewUrl && (
					<div className="flex flex-col gap-4">
						<ImageCropper imageUrl={previewUrl} onCropComplete={setCropArea} />
						<div>
							<button
								onClick={doCrop}
								disabled={!cropArea || processing}
								className={primaryBtn}
								aria-busy={processing}
							>
								{processing ? "Processing..." : "Continue"}
							</button>
						</div>
					</div>
				)}

				{step === "remove" && (
					<div className="flex flex-col gap-3">
						<button
							onClick={doRemove}
							disabled={!croppedBlob || processing}
							className={primaryBtn}
							aria-busy={processing}
						>
							{processing ? "Removing..." : "Remove Background"}
						</button>
						{croppedBlob ? (
							<img
								src={URL.createObjectURL(croppedBlob)}
								alt="Cropped preview"
								className="max-h-[300px] rounded object-contain"
							/>
						) : null}
					</div>
				)}

				{step === "vector" && (
					<div className="flex flex-col gap-3">
						<button
							onClick={doVectorize}
							disabled={!segmentedBlob || processing}
							className={primaryBtn}
							aria-busy={processing}
						>
							{processing ? "Vectorizing..." : "Vectorize Outline"}
						</button>
						{segmentedBlob ? (
							<img
								src={URL.createObjectURL(segmentedBlob)}
								alt="Segmented preview"
								className="max-h-[300px] rounded bg-transparent object-contain"
							/>
						) : null}
					</div>
				)}

				{step === "export" && (
					<div className="flex flex-col gap-4">
						<div className="flex gap-3">
							<button onClick={downloadSvg} disabled={polylines.length === 0 || processing} className={secondaryBtn}>Download SVG</button>
							<button onClick={downloadDxf} disabled={polylines.length === 0 || processing} className={secondaryBtn}>Download DXF</button>
							<button onClick={downloadStl} disabled={polylines.length === 0 || processing} className={secondaryBtn}>Download STL</button>
							<button onClick={doVectorize} disabled={!segmentedBlob || processing} className={primaryBtn} aria-busy={processing}>{processing ? "Vectorizing..." : "Vectorize again"}</button>
						</div>
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
							{segmentedBlob ? (
								<img
									src={URL.createObjectURL(segmentedBlob)}
									alt="Segmentation"
									className="rounded object-contain"
								/>
							) : null}
							<div className="w-full h-[300px] bg-black/5 rounded overflow-hidden">
								{polylines.length === 0 || !vectorSize ? (
									<div className="w-full h-full grid place-items-center text-sm opacity-60">No outline found. Try a clearer crop.</div>
								) : (
									<svg
										className="w-full h-full"
										viewBox={`0 0 ${vectorSize.width} ${vectorSize.height}`}
										preserveAspectRatio="xMidYMid meet"
									>
										{polylines.map((line, idx) => (
											<polyline
												key={idx}
												fill="none"
												stroke="black"
												strokeWidth={3}
												points={line.map((p) => `${p.x},${p.y}`).join(" ")}
											/>
										))}
									</svg>
								)}
							</div>
						</div>
					</div>
				)}
			</div>
		</div>
	);
}
