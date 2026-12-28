import { ChevronDown, Info, Maximize2, Scan, Sun } from 'lucide-react';
import type { SideId } from './engine';

interface Props {
  sizes: Record<SideId, { width: number; height: number }>;
}

export default function PhotoNotes({ sizes }: Props) {
  const { front, back } = sizes;
  const sameSize = front.width === back.width && front.height === back.height;
  const sizeText = sameSize
    ? `Both demo bases are ${front.width} × ${front.height} px`
    : `Front is ${front.width} × ${front.height} px; back is ${back.width} × ${back.height} px`;

  return (
    <details className="notes-card" open>
      <summary>
        <span className="summary-left">
          <Info size={17} strokeWidth={2.3} aria-hidden="true" />
          Photo check · demo bases
        </span>
        <ChevronDown size={18} className="chev" aria-hidden="true" />
      </summary>
      <div className="notes-body">
        <div className="note-item">
          <span className="note-icon">
            <Sun size={15} strokeWidth={2.2} aria-hidden="true" />
          </span>
          <div>
            <strong>Lighting</strong>
            <p>Soft, even studio light from the upper left. No strong colour cast. This is good for recolouring and realistic print shading.</p>
          </div>
        </div>
        <div className="note-item">
          <span className="note-icon">
            <Scan size={15} strokeWidth={2.2} aria-hidden="true" />
          </span>
          <div>
            <strong>Angle</strong>
            <p>Straight-on flat lay with almost no perspective. Front and back differ a little in scale and hem height, so place each print separately.</p>
          </div>
        </div>
        <div className="note-item">
          <span className="note-icon">
            <Maximize2 size={15} strokeWidth={2.2} aria-hidden="true" />
          </span>
          <div>
            <strong>Resolution</strong>
            <p>{sizeText}. Clear on a phone and for social posts. Too small for large product pages or print. Export cannot add detail.</p>
          </div>
        </div>
        <p className="demo-warning">
          <strong>Demo only.</strong> These are AI-made stand-in shirts, not your photos. Lighting, angle and resolution of your own photos still need a check before the final bases are used.
        </p>
      </div>
    </details>
  );
}
