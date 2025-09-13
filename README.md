# Image to CAD (Web)

A Next.js (TypeScript, Tailwind) app that converts a face photo into a flat 2D outline and exports SVG, DXF, or STL (optional extrusion).

Flow:
- Upload → circular crop → background removal → vectorize outline → export

Tech:
- Crop: react-easy-crop
- Background removal: @imgly/background-removal (in-browser)
- Vectorization: marching squares via d3-contour + simplify-js
- Exports: dxf-writer, @jscad/modeling + @jscad/stl-serializer

## Getting started

1. Install

```bash
cd web
npm install
```

2. Run dev

```bash
npm run dev
```

3. Build

```bash
npm run build && npm run start
```

## Notes
- All processing is local in-browser; no server keys required.
- For large images, initial model load may take a few seconds on first background removal.
- STL export extrudes the 2D outline to a flat solid (2mm by default).
