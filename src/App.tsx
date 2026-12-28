import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { AlertTriangle, Check, Info, Loader2, RefreshCw } from 'lucide-react';
import ColorPanel from './ColorPanel';
import ExportPanel from './ExportPanel';
import PhotoNotes from './PhotoNotes';
import PrintPanel from './PrintPanel';
import Stage from './Stage';
import { BASE_DEFS, COLOR_PRESETS, PREVIEW_MAX_SIDE, SAMPLE_PRINT_URL } from './config';
import {
  createPrintAsset,
  defaultTransformFor,
  hexToRgb,
  loadBaseSource,
  prepareBase,
  renderToContext,
  rgbToHex,
  type BaseSource,
  type PreparedBase,
  type PrintTransform,
  type Rgb,
  type SideId,
} from './engine';
import type { PrintLayer, SideMap } from './types';

type ToastKind = 'ok' | 'info' | 'error';
interface ToastState {
  id: number;
  message: string;
  kind: ToastKind;
}

const INITIAL_PRESET = COLOR_PRESETS.find((p) => p.name === 'Forest') ?? COLOR_PRESETS[0];

function previewDims(source: BaseSource): { width: number; height: number } {
  const scale = Math.min(1, PREVIEW_MAX_SIDE / Math.max(source.width, source.height));
  return {
    width: Math.max(2, Math.round(source.width * scale)),
    height: Math.max(2, Math.round(source.height * scale)),
  };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 6000);
}

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export default function App() {
  const [sources, setSources] = useState<SideMap<BaseSource> | null>(null);
  const [prepared, setPrepared] = useState<SideMap<PreparedBase> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [side, setSide] = useState<SideId>('front');
  const [color, setColor] = useState<Rgb>(() => hexToRgb(INITIAL_PRESET.hex)!);
  const [colorName, setColorName] = useState<string | null>(INITIAL_PRESET.name);
  const [prints, setPrints] = useState<SideMap<PrintLayer | null>>({ front: null, back: null });
  const [acrossPlacket, setAcrossPlacket] = useState(false);
  const [foldWrap, setFoldWrap] = useState(0.72);
  const [busySide, setBusySide] = useState<SideId | null>(null);
  const [exporting, setExporting] = useState<'idle' | 'single' | 'both'>('idle');
  const [toast, setToast] = useState<ToastState | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingSideRef = useRef<SideId>('front');
  const exportCacheRef = useRef<Partial<SideMap<PreparedBase>>>({});

  // Load demo bases and prepare their shading maps once.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [front, back] = await Promise.all([
          loadBaseSource(BASE_DEFS.front),
          loadBaseSource(BASE_DEFS.back),
        ]);
        if (!alive) return;
        const dims = { front: previewDims(front), back: previewDims(back) };
        const frontPrep = prepareBase(front, dims.front.width, dims.front.height);
        const backPrep = prepareBase(back, dims.back.width, dims.back.height);
        if (!alive) return;
        if (frontPrep.width === front.width && frontPrep.height === front.height) {
          exportCacheRef.current.front = frontPrep;
        }
        if (backPrep.width === back.width && backPrep.height === back.height) {
          exportCacheRef.current.back = backPrep;
        }
        setSources({ front, back });
        setPrepared({ front: frontPrep, back: backPrep });
      } catch (err) {
        if (alive) setLoadError(err instanceof Error ? err.message : 'The demo shirts could not be loaded.');
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => {
      setToast((cur) => (cur && cur.id === toast.id ? null : cur));
    }, 3600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const showToast = (message: string, kind: ToastKind = 'ok') => {
    setToast({ id: Date.now() + Math.random(), message, kind });
  };

  const pickFile = () => {
    pendingSideRef.current = side;
    fileInputRef.current?.click();
  };

  const addAssetToSide = (asset: Awaited<ReturnType<typeof createPrintAsset>>, target: SideId) => {
    if (!sources) return;
    const s = sources[target];
    setPrints((prev) => ({
      ...prev,
      [target]: {
        asset,
        transform: defaultTransformFor(asset, s.width, s.height, target),
      },
    }));
  };

  const handleUpload = async (file: File, target: SideId) => {
    if (!sources) return;
    setBusySide(target);
    try {
      const asset = await createPrintAsset(file);
      addAssetToSide(asset, target);
      setSide(target);
      showToast(
        asset.hasTransparency
          ? `PNG added to the ${target}. Drag, pinch and twist to place it.`
          : `PNG added to the ${target}. It has no clear areas, so its rectangle will print.`,
        asset.hasTransparency ? 'ok' : 'info',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'That PNG could not be added.', 'error');
    } finally {
      setBusySide(null);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void handleUpload(file, pendingSideRef.current);
  };

  const useSamplePrint = async () => {
    if (!sources) return;
    const target = side;
    setBusySide(target);
    try {
      const res = await fetch(SAMPLE_PRINT_URL);
      if (!res.ok) throw new Error('The sample print could not be loaded.');
      const blob = await res.blob();
      const file = new File([blob], 'golden-hour-sample.png', { type: 'image/png' });
      const asset = await createPrintAsset(file);
      addAssetToSide(asset, target);
      showToast(`Sample print added to the ${target}. Drag, pinch and twist to place it.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'The sample print could not be loaded.', 'error');
    } finally {
      setBusySide(null);
    }
  };

  const removePrint = (target: SideId) => {
    setPrints((prev) => ({ ...prev, [target]: null }));
    showToast(`Print removed from the ${target}.`, 'info');
  };

  const copyToOther = () => {
    if (!sources) return;
    const other: SideId = side === 'front' ? 'back' : 'front';
    const layer = prints[side];
    if (!layer) return;
    setPrints((prev) => ({
      ...prev,
      [other]: {
        asset: layer.asset,
        transform: defaultTransformFor(layer.asset, sources[other].width, sources[other].height, other),
      },
    }));
    showToast(`Design added to the ${other}. Switch sides to adjust it.`);
  };

  const updateTransform = (transform: PrintTransform) => {
    setPrints((prev) => {
      const cur = prev[side];
      if (!cur) return prev;
      return { ...prev, [side]: { ...cur, transform } };
    });
  };

  const handleColor = (rgb: Rgb, name: string | null) => {
    setColor(rgb);
    setColorName(name);
  };

  const exportSide = async (target: SideId): Promise<{ width: number; height: number }> => {
    if (!sources) throw new Error('Bases are not ready.');
    const source = sources[target];
    let prep = exportCacheRef.current[target];
    if (!prep || prep.width !== source.width || prep.height !== source.height) {
      prep = prepareBase(source, source.width, source.height);
      exportCacheRef.current[target] = prep;
    }
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas is not available.');
    const layer = prints[target];
    renderToContext(ctx, prep, {
      color,
      print: layer ? { asset: layer.asset, transform: layer.transform } : null,
      acrossPlacket: target === 'front' && acrossPlacket,
      foldWrap,
    });
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The PNG could not be created.');
    const filename = `cropped-${target}-${rgbToHex(color).slice(1)}${layer ? '-print' : ''}.png`;
    downloadBlob(blob, filename);
    return { width: source.width, height: source.height };
  };

  const handleExport = async () => {
    if (exporting !== 'idle') return;
    const target = side;
    setExporting('single');
    await wait(60);
    try {
      const { width, height } = await exportSide(target);
      showToast(`${target === 'front' ? 'Front' : 'Back'} PNG saved · ${width} × ${height} px`);
    } catch {
      showToast('Export failed. Please try again.', 'error');
    } finally {
      setExporting('idle');
    }
  };

  const handleExportBoth = async () => {
    if (exporting !== 'idle') return;
    setExporting('both');
    await wait(60);
    try {
      const f = await exportSide('front');
      await wait(350);
      const b = await exportSide('back');
      showToast(`Front and back PNGs saved · ${f.width} × ${f.height} px`);
    } catch {
      showToast('Export failed. Please try again.', 'error');
    } finally {
      setExporting('idle');
    }
  };

  const hasPrint: SideMap<boolean> = { front: !!prints.front, back: !!prints.back };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand" aria-label="Cropped Print Studio">
          <span className="brand-name">
            Cropped<span className="brand-dot">.</span>
          </span>
          <span className="brand-sub">
            Print
            <br />
            Studio
          </span>
        </div>
        <span className="demo-pill">
          <span className="demo-dot" aria-hidden="true" />
          Demo bases
        </span>
      </header>

      {loadError ? (
        <div className="state-card" role="alert">
          <AlertTriangle size={30} strokeWidth={2} aria-hidden="true" />
          <h1>The studio could not open.</h1>
          <p>{loadError}</p>
          <button type="button" className="state-btn" onClick={() => window.location.reload()}>
            <RefreshCw size={16} strokeWidth={2.4} aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : !prepared || !sources ? (
        <div className="state-card" role="status" aria-live="polite">
          <Loader2 size={30} className="spin" aria-hidden="true" />
          <h1>Preparing the studio</h1>
          <p>Loading the front, the back and their fabric maps.</p>
        </div>
      ) : (
        <>
          <section className="intro" aria-label="Introduction">
            <h1>
              Your print.
              <br />
              <em>Real fabric.</em>
            </h1>
            <p>Recolour the shirt. Place your artwork. Export it at the photo&rsquo;s full size.</p>
          </section>

          <div className="workspace">
            <div className="stage-col">
              <Stage
                prep={prepared[side]}
                side={side}
                width={sources[side].width}
                height={sources[side].height}
                color={color}
                print={prints[side]}
                hasPrint={hasPrint}
                acrossPlacket={acrossPlacket}
                foldWrap={foldWrap}
                onSideChange={setSide}
                onTransformChange={updateTransform}
                onRequestPrint={pickFile}
              />
            </div>

            <div className="controls">
              <ColorPanel color={color} colorName={colorName} onChange={handleColor} />

              <PrintPanel
                side={side}
                print={prints[side]}
                busy={busySide === side}
                otherHasPrint={hasPrint[side === 'front' ? 'back' : 'front']}
                acrossPlacket={acrossPlacket}
                foldWrap={foldWrap}
                onPickFile={pickFile}
                onRemove={() => removePrint(side)}
                onUseSample={() => void useSamplePrint()}
                onCopyToOther={copyToOther}
                onAcrossChange={setAcrossPlacket}
                onFoldWrapChange={setFoldWrap}
              />

              <ExportPanel
                side={side}
                width={sources[side].width}
                height={sources[side].height}
                busy={exporting}
                bothHavePrints={hasPrint.front && hasPrint.back}
                onExport={() => void handleExport()}
                onExportBoth={() => void handleExportBoth()}
              />

              <PhotoNotes
                sizes={{
                  front: { width: sources.front.width, height: sources.front.height },
                  back: { width: sources.back.width, height: sources.back.height },
                }}
              />
            </div>
          </div>

          <p className="privacy-foot">Your photos and artwork stay in this browser.</p>
        </>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,.png"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleFileChange}
      />

      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status" aria-live="polite">
          {toast.kind === 'error' ? (
            <AlertTriangle size={17} strokeWidth={2.4} aria-hidden="true" />
          ) : toast.kind === 'info' ? (
            <Info size={17} strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <Check size={17} strokeWidth={2.8} aria-hidden="true" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
