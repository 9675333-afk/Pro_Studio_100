export interface ProfileRing {
  d: number; // distance from outer edge in mm
  h: number; // height from back face in mm (total thickness 22mm, zBack = -11)
}

export interface FacadeProfileDef {
  id: string;
  name: string;
  shortName: string;
  thicknessMm: number;
  frameWidthMm: number;
  description: string;
  priceSqmAdd: number; // additional price over base MDF per sqm
  rings: ProfileRing[];
}

export const FACADE_PROFILES: FacadeProfileDef[] = [
  {
    id: 'fiesta-classic',
    name: 'Фрезеровка Fiesta (рамка 76 мм)',
    shortName: 'Fiesta 22мм',
    thicknessMm: 22,
    frameWidthMm: 76,
    description: 'Классический профиль 22 мм: фаска 14 мм, два V-паза, плато 39 мм, скос 23 мм и филёнка.',
    priceSqmAdd: 0,
    rings: [
      { d: 0, h: 19 },
      { d: 13, h: 22 },
      { d: 14, h: 20.5 },
      { d: 15, h: 22 },
      { d: 52, h: 22 },
      { d: 53, h: 20.5 },
      { d: 54, h: 22 },
      { d: 76, h: 14 },
      { d: 76, h: 9 },
    ],
  },
  {
    id: 'provence',
    name: 'Прованс (рамка 55 мм, скос)',
    shortName: 'Прованс 22мм',
    thicknessMm: 22,
    frameWidthMm: 55,
    description: 'Узкая элегантная рамка 55 мм с мягким внутренним скосом и глубокой филёнкой.',
    priceSqmAdd: 350,
    rings: [
      { d: 0, h: 20 },
      { d: 10, h: 22 },
      { d: 12, h: 20.5 },
      { d: 14, h: 22 },
      { d: 41, h: 22 },
      { d: 55, h: 14 },
      { d: 55, h: 9 },
    ],
  },
  {
    id: 'neo-classic',
    name: 'Неоклассика (двойная ступень)',
    shortName: 'Неоклассика',
    thicknessMm: 22,
    frameWidthMm: 70,
    description: 'Современная классика с двухуровневой фрезеровкой рамки и тонким разделительным пазом.',
    priceSqmAdd: 500,
    rings: [
      { d: 0, h: 19 },
      { d: 12, h: 22 },
      { d: 25, h: 22 },
      { d: 27, h: 20 },
      { d: 29, h: 22 },
      { d: 70, h: 14 },
      { d: 70, h: 9 },
    ],
  },
  {
    id: 'modern-line',
    name: 'Модерн с пазами (3 линии)',
    shortName: 'Модерн линии',
    thicknessMm: 22,
    frameWidthMm: 40,
    description: 'Лаконичный фасад с тремя аккуратными декоративными продольными канавками.',
    priceSqmAdd: 400,
    rings: [
      { d: 0, h: 22 },
      { d: 12, h: 22 },
      { d: 13, h: 20.5 },
      { d: 14, h: 22 },
      { d: 24, h: 22 },
      { d: 25, h: 20.5 },
      { d: 26, h: 22 },
      { d: 36, h: 22 },
      { d: 37, h: 20.5 },
      { d: 38, h: 22 },
      { d: 40, h: 22 },
    ],
  },
];

export const FACADE_PROFILE_MAP: Record<string, FacadeProfileDef> = FACADE_PROFILES.reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<string, FacadeProfileDef>,
);
