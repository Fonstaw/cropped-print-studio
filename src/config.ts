import type { SideId } from './engine';
import type { SideMap } from './types';

const base = import.meta.env.BASE_URL;

export interface BaseDef {
  id: SideId;
  label: string;
  photo: string;
  foreground: string;
  buttons: string | null;
  placket: string | null;
}

export const BASE_DEFS: SideMap<BaseDef> = {
  front: {
    id: 'front',
    label: 'Front',
    photo: `${base}bases/front-demo.webp`,
    foreground: `${base}bases/front-foreground.webp`,
    buttons: `${base}bases/front-buttons.webp`,
    placket: `${base}bases/front-placket.webp`,
  },
  back: {
    id: 'back',
    label: 'Back',
    photo: `${base}bases/back-demo.webp`,
    foreground: `${base}bases/back-foreground.webp`,
    buttons: null,
    placket: null,
  },
};

export interface ColorPreset {
  name: string;
  hex: string;
}

export const COLOR_PRESETS: ColorPreset[] = [
  { name: 'Bone', hex: '#E9E1CF' },
  { name: 'Ivory', hex: '#F8F7F2' },
  { name: 'Sand', hex: '#CFBDA1' },
  { name: 'Blush', hex: '#C89592' },
  { name: 'Terracotta', hex: '#B95032' },
  { name: 'Mustard', hex: '#D1A13A' },
  { name: 'Sage', hex: '#9EAD8F' },
  { name: 'Olive', hex: '#6B724B' },
  { name: 'Forest', hex: '#244437' },
  { name: 'Sky', hex: '#9BB7CB' },
  { name: 'Cobalt', hex: '#2A52A3' },
  { name: 'Navy', hex: '#1B2A44' },
  { name: 'Plum', hex: '#5A2D4E' },
  { name: 'Charcoal', hex: '#2D2F31' },
  { name: 'Black', hex: '#111214' },
];

export const SAMPLE_PRINT_URL = `${base}sample-print.png`;

/** Preview renders are capped here. Export always uses the base photo's native size. */
export const PREVIEW_MAX_SIDE = 1200;
