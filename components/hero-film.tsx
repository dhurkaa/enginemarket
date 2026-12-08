"use client";

import { useEffect, useState } from "react";

export function HeroFilm({ webm, mp4 }: { webm: string; mp4: string }) {
  const [allowed, setAllowed] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 961px)").matches;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    if (!wide || still || saveData) return;
    let timer = 0;
    const arm = () => {
      timer = window.setTimeout(() => setAllowed(true), 400);
    };
    if (document.readyState === "complete") arm();
    else window.addEventListener("load", arm, { once: true });
    return () => {
      window.removeEventListener("load", arm);
      window.clearTimeout(timer);
    };
  }, []);

  if (!allowed) return null;
  return (
    <div className="hero-film" data-playing={playing || undefined} aria-hidden="true">
      <video muted playsInline autoPlay preload="auto" disablePictureInPicture onPlaying={() => setPlaying(true)}>
        <source src={webm} type="video/webm" />
        <source src={mp4} type="video/mp4" />
      </video>
    </div>
  );
}
