"use client";

import React, { useCallback, useState } from "react";
import Cropper, { Area } from "react-easy-crop";
import { CroppedAreaPixels } from "@/lib/canvas";

type ImageCropperProps = {
  imageUrl: string;
  onCropComplete: (area: CroppedAreaPixels) => void;
};

export function ImageCropper({ imageUrl, onCropComplete }: ImageCropperProps) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  const onComplete = useCallback(
    (_: Area, croppedAreaPixels: Area) => {
      onCropComplete({
        width: croppedAreaPixels.width,
        height: croppedAreaPixels.height,
        x: croppedAreaPixels.x,
        y: croppedAreaPixels.y,
      });
    },
    [onCropComplete]
  );

  return (
    <div className="relative w-full h-[60vh] bg-black/5 dark:bg-white/5 rounded-lg overflow-hidden">
      <Cropper
        image={imageUrl}
        crop={crop}
        zoom={zoom}
        rotation={rotation}
        aspect={1}
        cropShape="round"
        showGrid={false}
        onCropChange={setCrop}
        onZoomChange={setZoom}
        onRotationChange={setRotation}
        onCropComplete={onComplete}
      />
      <div className="absolute bottom-2 left-2 right-2 flex items-center gap-3">
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
          className="w-full"
        />
      </div>
    </div>
  );
}


