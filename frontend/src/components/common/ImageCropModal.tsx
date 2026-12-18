import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Cropper, { type Area } from 'react-easy-crop';
import { X, Crop, Loader2, ZoomIn, ZoomOut, RotateCw, RotateCcw, Image as ImageIcon } from 'lucide-react';
import { useIsMobile } from '../../hooks/useIsMobile';

interface ImageCropModalProps {
    imageUrl: string;
    uploading: boolean;
    onCancel: () => void;
    onConfirm: (croppedAreaPixels: Area, rotation: number) => void;
    onUseOriginal: () => void;
}

const CROP_ASPECT = 3 / 2;

export const ImageCropModal = ({ imageUrl, uploading, onCancel, onConfirm, onUseOriginal }: ImageCropModalProps) => {
    const isMobile = useIsMobile();
    const [crop, setCrop] = useState({ x: 0, y: 0 });
    const [zoom, setZoom] = useState(1);
    const [rotation, setRotation] = useState(0);
    const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
    const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);
    const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
        let active = true;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            if (active) setLoadedImage(img);
        };
        img.src = imageUrl;
        return () => {
            active = false;
        };
    }, [imageUrl]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !uploading) onCancel();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [uploading, onCancel]);

    const normRot = ((rotation % 360) + 360) % 360;
    const swapped = normRot === 90 || normRot === 270;
    const effW = loadedImage ? (swapped ? loadedImage.naturalHeight : loadedImage.naturalWidth) : 0;
    const effH = loadedImage ? (swapped ? loadedImage.naturalWidth : loadedImage.naturalHeight) : 0;
    // Compared against the 3:2 target: narrower images (portrait, square, 4:3) fill width
    // and pan vertically; wider images (16:9, 21:9) fill height and pan horizontally.
    const objectFit: 'horizontal-cover' | 'vertical-cover' =
        effW > 0 && effH > 0 && effW / effH < CROP_ASPECT ? 'horizontal-cover' : 'vertical-cover';

    // Cache the rotated source canvas so dragging/zooming stays smooth on large phone photos.
    const rotatedCanvas = useMemo(() => {
        if (!loadedImage) return null;
        const c = document.createElement('canvas');
        c.width = swapped ? loadedImage.naturalHeight : loadedImage.naturalWidth;
        c.height = swapped ? loadedImage.naturalWidth : loadedImage.naturalHeight;
        const ctx = c.getContext('2d');
        if (!ctx) return null;
        ctx.translate(c.width / 2, c.height / 2);
        ctx.rotate((normRot * Math.PI) / 180);
        ctx.drawImage(loadedImage, -loadedImage.naturalWidth / 2, -loadedImage.naturalHeight / 2);
        return c;
    }, [loadedImage, normRot, swapped]);

    // Draw the exact rotated + cropped pixels that getCroppedImg() will upload,
    // guaranteeing the card preview matches the saved banner 1:1 (including rotations).
    useEffect(() => {
        const canvas = previewCanvasRef.current;
        if (!canvas || !rotatedCanvas || !croppedAreaPixels) return;
        const { x, y, width, height } = croppedAreaPixels;
        if (width <= 0 || height <= 0) return;

        const outW = 600;
        const outH = Math.round(outW / CROP_ASPECT);
        if (canvas.width !== outW) canvas.width = outW;
        if (canvas.height !== outH) canvas.height = outH;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, outW, outH);
        ctx.drawImage(rotatedCanvas, x, y, width, height, 0, 0, outW, outH);
    }, [rotatedCanvas, croppedAreaPixels]);

    const clampZoom = (z: number) => Math.min(4, Math.max(1, Number(z.toFixed(2))));

    const handleRotate = () => {
        setRotation(r => (r + 90) % 360);
        setCrop({ x: 0, y: 0 });
        setZoom(1);
    };

    const handleReset = () => {
        setCrop({ x: 0, y: 0 });
        setZoom(1);
        setRotation(0);
    };

    const iconBtnStyle: React.CSSProperties = {
        width: '36px',
        height: '36px',
        padding: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    };

    const controlsBar = (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'nowrap' }}>
            <button type="button" onClick={() => setZoom(z => clampZoom(z - 0.1))} className="btn btn-outline" style={iconBtnStyle} title="Zoom out" aria-label="Zoom out">
                <ZoomOut size={16} />
            </button>
            <input
                type="range"
                aria-label="Crop zoom"
                value={zoom}
                min={1} max={4} step={0.05}
                onChange={(e) => setZoom(Number(e.target.value))}
                style={{ flex: 1, minWidth: '60px', accentColor: 'var(--bcss-red)' }}
            />
            <button type="button" onClick={() => setZoom(z => clampZoom(z + 0.1))} className="btn btn-outline" style={iconBtnStyle} title="Zoom in" aria-label="Zoom in">
                <ZoomIn size={16} />
            </button>
            <div style={{ width: '1px', height: '22px', background: 'var(--border)', flexShrink: 0 }} />
            <button type="button" onClick={handleRotate} className="btn btn-outline" style={iconBtnStyle} title="Rotate 90°" aria-label="Rotate 90 degrees">
                <RotateCw size={16} />
            </button>
            <button type="button" onClick={handleReset} className="btn btn-outline" style={iconBtnStyle} title="Reset crop" aria-label="Reset crop">
                <RotateCcw size={16} />
            </button>
        </div>
    );

    const previewBlock = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%', maxWidth: isMobile ? '280px' : '100%', margin: isMobile ? '0 auto' : 0 }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 800, fontFamily: 'var(--font-display)', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <ImageIcon size={13} /> Card preview (3:2)
            </div>
            <canvas
                ref={previewCanvasRef}
                style={{
                    width: '100%',
                    aspectRatio: '3 / 2',
                    display: 'block',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-strong)',
                    boxShadow: 'var(--shadow-sm)',
                    background: 'var(--bg-secondary)',
                }}
            />
        </div>
    );

    return createPortal(
        <div
            className="modal-overlay"
            style={{
                position: 'fixed',
                top: 0, bottom: 0, left: 0, right: 0,
                zIndex: 9999,
                background: 'rgba(10, 14, 26, 0.88)',
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: isMobile ? '10px' : '20px',
            }}
        >
            <div
                className="modal"
                role="dialog"
                aria-modal="true"
                aria-label="Crop Banner Photo"
                style={{
                    width: '100%',
                    maxWidth: isMobile ? '480px' : '860px',
                    maxHeight: '94dvh',
                    overflowY: 'auto',
                    padding: isMobile ? '16px 14px calc(env(safe-area-inset-bottom, 0px) + 16px)' : '24px 28px',
                    background: '#FFFFFF',
                    boxShadow: '0 25px 60px rgba(0,0,0,0.5)',
                    // Avoid scale/slide transform on mount so react-easy-crop measures the true 3:2 box size immediately
                    animation: 'none',
                }}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isMobile ? '10px' : '16px' }}>
                    <h3 style={{ fontSize: isMobile ? '1.1rem' : '1.25rem', fontFamily: 'var(--font-display)', margin: 0, display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-main)' }}>
                        <Crop size={20} style={{ color: 'var(--bcss-red)' }} /> Crop Banner Photo
                    </h3>
                    <button type="button" aria-label="Close crop dialog" disabled={uploading} onClick={onCancel} className="btn btn-ghost" style={{ padding: '6px' }}>
                        <X size={20} />
                    </button>
                </div>

                {/* Desktop: side-by-side 3:2 cropper + live preview so the whole modal fits without scrolling even on 720p screens */}
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 1fr) 260px',
                    gap: isMobile ? '12px' : '22px',
                    alignItems: 'start',
                }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
                        <div style={{
                            position: 'relative',
                            width: '100%',
                            maxWidth: isMobile ? 'min(100%, calc(42dvh * 1.5))' : 'min(100%, calc(56dvh * 1.5))',
                            margin: '0 auto',
                            aspectRatio: '3 / 2',
                            background: '#0F172A',
                            borderRadius: 'var(--radius-md)',
                            overflow: 'hidden',
                            border: '1px solid var(--border)',
                        }}>
                            <Cropper
                                key={`${imageUrl}-${normRot}`}
                                image={imageUrl}
                                crop={crop}
                                zoom={zoom}
                                rotation={normRot}
                                aspect={CROP_ASPECT}
                                objectFit={objectFit}
                                showGrid={true}
                                minZoom={1}
                                maxZoom={4}
                                onCropChange={setCrop}
                                onZoomChange={setZoom}
                                onCropComplete={(_area, areaPixels) => {
                                    setCroppedAreaPixels(areaPixels);
                                }}
                            />
                        </div>
                        {controlsBar}
                    </div>

                    <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: isMobile ? '8px' : '12px',
                        padding: isMobile ? '0' : '14px',
                        background: isMobile ? 'transparent' : 'var(--bg-secondary)',
                        borderRadius: 'var(--radius-md)',
                        border: isMobile ? 'none' : '1px solid var(--border)',
                    }}>
                        {previewBlock}
                        <p style={{ margin: 0, fontSize: '0.78rem', lineHeight: 1.45, color: 'var(--text-muted)' }}>
                            Drag the poster to frame the club title inside the 3:2 box. This preview matches exactly what students see on club cards.
                        </p>
                    </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: isMobile ? '14px' : '20px', flexWrap: 'wrap' }}>
                    <button type="button" onClick={onCancel} disabled={uploading} className="btn btn-outline">Cancel</button>
                    <button type="button" onClick={onUseOriginal} disabled={uploading} className="btn btn-outline" style={{ gap: '8px' }}>
                        <ImageIcon size={15} /> Use original
                    </button>
                    <button type="button" onClick={() => croppedAreaPixels && onConfirm(croppedAreaPixels, normRot)} disabled={uploading || !croppedAreaPixels} className="btn btn-red" style={{ gap: '8px' }}>
                        {uploading ? <><Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> Processing...</> : 'Crop & Upload'}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
};
