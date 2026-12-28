import { Copy, Loader2, RefreshCw, Trash2, Upload } from 'lucide-react';
import type { SideId } from './engine';
import type { PrintLayer } from './types';

interface Props {
  side: SideId;
  print: PrintLayer | null;
  busy: boolean;
  otherHasPrint: boolean;
  acrossPlacket: boolean;
  foldWrap: number;
  onPickFile: () => void;
  onRemove: () => void;
  onUseSample: () => void;
  onCopyToOther: () => void;
  onAcrossChange: (value: boolean) => void;
  onFoldWrapChange: (value: number) => void;
}

export default function PrintPanel({
  side,
  print,
  busy,
  otherHasPrint,
  acrossPlacket,
  foldWrap,
  onPickFile,
  onRemove,
  onUseSample,
  onCopyToOther,
  onAcrossChange,
  onFoldWrapChange,
}: Props) {
  const other = side === 'front' ? 'back' : 'front';
  const sideLabel = side === 'front' ? 'front' : 'back';
  const foldsOn = foldWrap > 0;
  const placketOn = side === 'front' && acrossPlacket;

  return (
    <section className="panel" aria-labelledby="print-title">
      <div className="panel-head">
        <div>
          <span className="eyebrow">02 / Artwork</span>
          <h2 id="print-title">Your print</h2>
        </div>
        <span className="side-chip">On the {sideLabel}</span>
      </div>

      {!print ? (
        <>
          <button type="button" className="dropzone" onClick={onPickFile} disabled={busy}>
            <span className="drop-icon">
              {busy ? <Loader2 size={20} className="spin" aria-hidden="true" /> : <Upload size={20} strokeWidth={2.3} aria-hidden="true" />}
            </span>
            <span className="drop-copy">
              <strong>{busy ? 'Reading PNG…' : 'Upload transparent PNG'}</strong>
              <small>PNG only · processed on your device</small>
            </span>
          </button>
          <p className="sample-row">
            No PNG handy?{' '}
            <button type="button" className="text-link inline" onClick={onUseSample} disabled={busy}>
              Try the sample print
            </button>
          </p>
        </>
      ) : (
        <>
          <div className="print-file">
            <div className="thumb">
              <img src={print.asset.image.src} alt="" draggable={false} />
            </div>
            <div className="file-meta">
              <strong title={print.asset.name}>{print.asset.name}</strong>
              <span>
                {print.asset.width} × {print.asset.height} px
              </span>
            </div>
            <button type="button" className="icon-btn" onClick={onPickFile} title="Replace PNG" aria-label="Replace PNG">
              <RefreshCw size={16} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <button type="button" className="icon-btn danger" onClick={onRemove} title="Remove print" aria-label={`Remove print from the ${sideLabel}`}>
              <Trash2 size={16} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
          {!print.asset.hasTransparency && (
            <p className="inline-warn">This PNG has no clear pixels, so its full rectangle will be printed.</p>
          )}
          {!otherHasPrint && (
            <button type="button" className="text-link" onClick={onCopyToOther}>
              <Copy size={14} strokeWidth={2.3} aria-hidden="true" />
              Also place this design on the {other}
            </button>
          )}
        </>
      )}

      <div className="option-list">
        <div className="option-row">
          <div>
            <strong id="fold-label">Follow fabric folds</strong>
            <small>Wrap the ink over real creases.</small>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={foldsOn}
            aria-labelledby="fold-label"
            className="switch"
            onClick={() => onFoldWrapChange(foldsOn ? 0 : 0.72)}
          >
            <span />
          </button>
        </div>
        {foldsOn && (
          <div className="slider-row">
            <label htmlFor="wrap-strength">Fold wrap</label>
            <input
              id="wrap-strength"
              type="range"
              min="0"
              max="100"
              step="5"
              value={Math.round(foldWrap * 100)}
              aria-label="Fold wrap strength"
              onChange={(e) => onFoldWrapChange(Number(e.target.value) / 100)}
              style={{ background: `linear-gradient(to right, var(--accent) ${Math.round(foldWrap * 100)}%, #DCD3C5 ${Math.round(foldWrap * 100)}%)` }}
            />
            <output htmlFor="wrap-strength">{Math.round(foldWrap * 100)}%</output>
          </div>
        )}
        <div className={`option-row${side === 'back' ? ' is-disabled' : ''}`}>
          <div>
            <strong id="placket-label">Print across placket</strong>
            <small>
              {side === 'front'
                ? 'Let ink cross the button strip. Buttons stay on top.'
                : 'Only the front has a placket.'}
            </small>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={placketOn}
            aria-labelledby="placket-label"
            className="switch"
            disabled={side === 'back'}
            onClick={() => onAcrossChange(!acrossPlacket)}
          >
            <span />
          </button>
        </div>
      </div>
    </section>
  );
}
