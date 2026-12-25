import { useEffect, useRef } from 'react';
import { branding } from '../config/branding.js';

const WIDTH = 600;
const HEIGHT = 400;
const STRIP = 4;
// Keep the complete 3:2 artwork inside the canvas at every wave position.
const HORIZONTAL_PADDING = 36;
const VERTICAL_PADDING = 24;
const LEFT_CLOTH = [[12, 250], [90, 190], [200, 160], [320, 145], [430, 125], [470, 145],
  [465, 300], [440, 450], [380, 595], [220, 650], [50, 715], [10, 680]];

export default function WavingAssociationFlag() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!context) return undefined;

    const flag = new Image();
    let frame = 0;
    let start = 0;
    let active = true;

    function draw(now) {
      if (!active || motion.matches || !flag.complete || !flag.naturalWidth) return;
      if (!start) start = now;
      const phase = (now - start) / 430;
      const scale = Math.min((WIDTH - HORIZONTAL_PADDING * 2) / flag.naturalWidth,
        (HEIGHT - VERTICAL_PADDING * 2) / flag.naturalHeight);
      const drawWidth = flag.naturalWidth * scale;
      const drawHeight = flag.naturalHeight * scale;
      const left = (WIDTH - drawWidth) / 2;
      const top = (HEIGHT - drawHeight) / 2;
      context.clearRect(0, 0, WIDTH, HEIGHT);
      // The complete source remains stationary beneath the cloth animation.
      // In particular, neither crossed pole nor the bottom emblem is warped.
      context.drawImage(flag, left, top, drawWidth, drawHeight);
      for (const side of ['left', 'right']) {
        context.save();
        context.beginPath();
        LEFT_CLOTH.forEach(([sourceX, sourceY], index) => {
          const x = left + (side === 'left' ? sourceX : flag.naturalWidth - sourceX) * scale;
          const y = top + sourceY * scale;
          if (index === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.closePath();
        context.clip();
        context.globalAlpha = 0.7;
        for (let x = 0; x < drawWidth; x += STRIP) {
          const position = x / drawWidth;
          const distance = side === 'left' ? Math.max(0, (0.45 - position) / 0.45)
            : Math.max(0, (position - 0.55) / 0.45);
          const stripWidth = Math.min(STRIP, drawWidth - x);
          const wave = Math.sin(phase - distance * 8) * distance * 12;
          context.drawImage(flag, x / scale, 0, stripWidth / scale, flag.naturalHeight,
            left + x, top + wave, stripWidth + 0.5, drawHeight);
        }
        context.restore();
      }
      frame = window.requestAnimationFrame(draw);
    }

    function updateMotion() {
      window.cancelAnimationFrame(frame);
      context.clearRect(0, 0, WIDTH, HEIGHT);
      start = 0;
      if (!motion.matches && flag.complete && flag.naturalWidth) draw(performance.now());
    }

    flag.addEventListener('load', updateMotion);
    motion.addEventListener('change', updateMotion);
    flag.src = branding.flag;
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
