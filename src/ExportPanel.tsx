import { Download, Loader2 } from 'lucide-react';
import type { SideId } from './engine';

interface Props {
  side: SideId;
  width: number;
  height: number;
  busy: 'idle' | 'single' | 'both';
  bothHavePrints: boolean;
  onExport: () => void;
  onExportBoth: () => void;
}

export default function ExportPanel({ side, width, height, busy, bothHavePrints, onExport, onExportBoth }: Props) {
  const sideLabel = side === 'front' ? 'front' : 'back';
  const working = busy !== 'idle';
  return (
    <section className="export-panel" aria-labelledby="export-title">
      <span className="eyebrow">03 / Export</span>
      <h2 id="export-title">Ready to use it?</h2>
      <p>
        Full-size PNG of the {sideLabel}. Exactly {width} × {height} px — the photo&rsquo;s original size.
      </p>
      <button type="button" className="export-btn" onClick={onExport} disabled={working}>
        {working ? (
          <Loader2 size={19} className="spin" aria-hidden="true" />
        ) : (
          <Download size={19} strokeWidth={2.4} aria-hidden="true" />
        )}
        <span>{working ? 'Rendering full size…' : `Export ${sideLabel} PNG`}</span>
        <span className="export-size">
          {width} × {height}
        </span>
      </button>
      {bothHavePrints && (
        <button type="button" className="export-both" onClick={onExportBoth} disabled={working}>
          Export both front and back
        </button>
      )}
    </section>
  );
}
