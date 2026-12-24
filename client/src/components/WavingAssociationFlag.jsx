import { useEffect, useRef } from 'react';
import { branding } from '../config/branding.js';

const WIDTH = 480;
const HEIGHT = 360;
const STRIP = 4;
// The supplied artwork has two crossed flags. The upper-left half frames one
// complete flag for the small header while retaining the original source file.
const SOURCE_WIDTH = 0.5;
const SOURCE_HEIGHT = 0.75;

export default function WavingAssociationFlag() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!context) return undefined;

    const flag = new Image();
    flag.src = branding.flag;
    let frame = 0;
    let start = 0;
    let active = true;

    function draw(now) {
      if (!active || motion.matches || !flag.complete || !flag.naturalWidth) return;
      if (!start) start = now;
      const phase = (now - start) / 430;
      const sourceWidth = flag.naturalWidth * SOURCE_WIDTH;
      const sourceHeight = flag.naturalHeight * SOURCE_HEIGHT;
      const scale = Math.min(WIDTH / sourceWidth, HEIGHT / sourceHeight);
      const drawWidth = sourceWidth * scale;
      const drawHeight = sourceHeight * scale;
      const left = (WIDTH - drawWidth) / 2;
      const top = (HEIGHT - drawHeight) / 2;
      context.clearRect(0, 0, WIDTH, HEIGHT);
      for (let x = 0; x < drawWidth; x += STRIP) {
        const distance = x / drawWidth;
        const stripWidth = Math.min(STRIP, drawWidth - x);
        // The pole stays steady while the free edge rises and falls.
        const wave = Math.sin(phase - distance * 9) * distance * 28;
        const swell = Math.cos(phase - distance * 9) * distance * 7;
        context.drawImage(flag, x / scale, 0, stripWidth / scale, sourceHeight,
          left + x, top + wave + Math.min(0, swell), stripWidth + 0.5, drawHeight - Math.abs(swell));
      }
      frame = window.requestAnimationFrame(draw);
    }

    function updateMotion() {
      window.cancelAnimationFrame(frame);
      context.clearRect(0, 0, WIDTH, HEIGHT);
      start = 0;
      if (!motion.matches && flag.complete && flag.naturalWidth) frame = window.requestAnimationFrame(draw);
    }

    flag.addEventListener('load', updateMotion);
    motion.addEventListener('change', updateMotion);
    updateMotion();
    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
      flag.removeEventListener('load', updateMotion);
      motion.removeEventListener('change', updateMotion);
    };
  }, []);

  return <span className="header-flag" role="img" aria-label="Official association flag waving">
    <canvas ref={canvasRef} className="header-flag__canvas" width={WIDTH} height={HEIGHT} aria-hidden="true" />
    <span className="header-flag__still" aria-hidden="true"><img className="header-flag__static" src={branding.flag} alt="" /></span>
  </span>;
}
