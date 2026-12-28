import { useEffect, useState } from 'react';
import { Check, Pipette } from 'lucide-react';
import { COLOR_PRESETS } from './config';
import { hexToRgb, rgbToHex, type Rgb } from './engine';

interface Props {
  color: Rgb;
  colorName: string | null;
  onChange: (rgb: Rgb, name: string | null) => void;
}

function presetNameFor(rgb: Rgb): string | null {
  const hex = rgbToHex(rgb);
  return COLOR_PRESETS.find((p) => p.hex.toUpperCase() === hex)?.name ?? null;
}

function checkColorFor(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#FFFFFF';
  const lum = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
  return lum > 150 ? '#1B1713' : '#FFF9EF';
}

export default function ColorPanel({ color, colorName, onChange }: Props) {
  const currentHex = rgbToHex(color);
  const [draft, setDraft] = useState(currentHex);
  const [error, setError] = useState('');

  useEffect(() => {
    setDraft(rgbToHex(color));
    setError('');
  }, [color]);

  const commit = (value: string, showError: boolean) => {
    const rgb = hexToRgb(value);
    if (!rgb) {
      if (showError) setError('Use 3 or 6 hex digits, like #1B2A44.');
      return false;
    }
    setDraft(rgbToHex(rgb));
    setError('');
    const name = presetNameFor(rgb);
    if (rgbToHex(rgb) !== currentHex || name !== colorName) onChange(rgb, name);
    return true;
  };

  const handleDraft = (raw: string) => {
    let v = raw.toUpperCase().replace(/\s/g, '');
    if (v && !v.startsWith('#')) v = `#${v}`;
    v = v.replace(/[^#0-9A-F]/g, '');
    let seenHash = false;
    v = v
      .split('')
      .filter((ch) => {
        if (ch !== '#') return true;
        if (seenHash) return false;
        seenHash = true;
        return true;
      })
      .join('')
      .slice(0, 7);
    setDraft(v);
    setError('');
    const digits = v.replace('#', '');
    if (digits.length === 6) commit(v, false);
  };

  const draftRgb = hexToRgb(draft);
  const isDirty = !!draftRgb && rgbToHex(draftRgb) !== currentHex;

  return (
    <section className="panel" aria-labelledby="color-title">
      <div className="panel-head">
        <div>
          <span className="eyebrow">01 / Fabric</span>
          <h2 id="color-title">Shirt color</h2>
        </div>
        <span className="value-chip">
          <i style={{ background: currentHex }} aria-hidden="true" />
          {colorName ?? 'Custom'}
        </span>
      </div>

      <div className="swatch-grid" role="group" aria-label="Color presets">
        {COLOR_PRESETS.map((preset) => {
          const selected = currentHex === preset.hex.toUpperCase();
          return (
            <button
              key={preset.hex}
              type="button"
              className={`swatch${selected ? ' is-selected' : ''}`}
              aria-pressed={selected}
              aria-label={`${preset.name} ${preset.hex}`}
              title={`${preset.name} · ${preset.hex}`}
              onClick={() => {
                const rgb = hexToRgb(preset.hex)!;
                setDraft(preset.hex);
                setError('');
                onChange(rgb, preset.name);
              }}
            >
              <span className="swatch-dot" style={{ background: preset.hex }}>
                {selected && <Check size={16} strokeWidth={3} color={checkColorFor(preset.hex)} aria-hidden="true" />}
              </span>
              <span className="swatch-name">{preset.name}</span>
            </button>
          );
        })}
      </div>

      <div className="hex-row">
        <div className={`hex-field${error ? ' is-error' : ''}`}>
          <input
            type="text"
            value={draft}
            onChange={(e) => handleDraft(e.target.value)}
            onBlur={() => commit(draft, true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit(draft, true);
                (e.target as HTMLInputElement).blur();
              }
            }}
            maxLength={7}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="characters"
            inputMode="text"
            placeholder="#1B2A44"
            aria-label="Hex colour code"
            aria-invalid={!!error}
          />
        </div>
        <button
          type="button"
          className="apply-btn"
          disabled={!isDirty}
          onClick={() => commit(draft, true)}
        >
          Apply
        </button>
        <label className="picker-btn" title="Open the colour picker">
          <input
            type="color"
            value={currentHex.toLowerCase()}
            aria-label="Pick a custom colour"
            onChange={(e) => {
              const rgb = hexToRgb(e.target.value);
              if (rgb) {
                setDraft(rgbToHex(rgb));
                setError('');
                onChange(rgb, presetNameFor(rgb));
              }
            }}
          />
          <Pipette size={14} strokeWidth={2.4} aria-hidden="true" />
          Pick
        </label>
      </div>
      {error ? (
        <p className="hex-error" role="alert">
          {error}
        </p>
      ) : (
        <p className="panel-note">One colour for front and back. Folds add real light and shadow.</p>
      )}
    </section>
  );
}
