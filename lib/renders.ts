export type StudioRender = { engineId: string; src: string; width: number; height: number; spec: string };

export const STUDIO_RENDERS: readonly StudioRender[] = [
  { engineId: "em-0023", src: "/renders/studio-n74b66c.webp", width: 1920, height: 1086, spec: "6.6 l twin‑turbo V12" },
  { engineId: "em-0024", src: "/renders/studio-s58b30a.webp", width: 1920, height: 1086, spec: "3.0 l twin‑turbo inline‑six, BMW M" },
  { engineId: "em-0003", src: "/renders/studio-139580.webp", width: 1920, height: 1086, spec: "2.0 l turbo inline‑four" },
];

export const HERO_FILM = { engineId: "em-0001", webm: "/renders/hero-b58b30b.webm", mp4: "/renders/hero-b58b30b.mp4" } as const;
