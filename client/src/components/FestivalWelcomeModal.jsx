import { useEffect, useRef, useState } from 'react';
import { branding } from '../config/branding.js';
import { festivalCampaign } from '../config/FestivalCampaignConfig.js';
import { dismissFestival, festivalWasDismissed, useFestivalPhase } from './FestivalGreetingBanner.jsx';

export default function FestivalWelcomeModal() {
  const phase = useFestivalPhase();
  const [dismissed, setDismissed] = useState(() => festivalWasDismissed('welcome'));
  const [closing, setClosing] = useState(false);
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const restoreFocus = useRef(null);
  const open = Boolean(phase && !dismissed);

  useEffect(() => {
    if (!open) return undefined;
    restoreFocus.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    function onKey(event) {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current?.click(); return; }
      if (event.key !== 'Tab') return;
      const focusable = [...dialogRef.current.querySelectorAll('button:not([disabled])')];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previousOverflow; restoreFocus.current?.focus?.(); };
  }, [open]);

  function close() {
    if (closing) return;
    setClosing(true);
    setTimeout(() => { dismissFestival('welcome'); setDismissed(true); }, 170);
  }

  if (!open) return null;
  return <div className={`festival-overlay${closing ? ' festival-overlay--closing' : ''}`} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="festival-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="festival-title" aria-describedby="festival-description">
      <div className="festival-dialog__art" role="img" aria-label="Pongal harvest at sunrise with a welding worker" />
      <div className="festival-dialog__content">
        <button ref={closeRef} type="button" className="festival-dialog__close" aria-label="Close festival greeting" onClick={close}>×</button>
        <div className="festival-dialog__brand"><img src={branding.logo} alt="WTS official logo" width="64" height="64" /><div><strong lang="ta">{branding.nameTamil}</strong><span>{branding.nameEnglish}</span></div><img className="festival-dialog__flag" src={branding.flag} alt="WTS official double flag" width="80" height="54" /></div>
        <p className="festival-dialog__phase" lang="ta">{phase.eyebrowTamil}</p>
        <h1 id="festival-title"><span>Happy</span><span>New Year <em>2027</em></span><span>&amp; Happy Pongal</span></h1>
        <p className="festival-dialog__tamil-heading" lang="ta">{festivalCampaign.headingTamil}</p>
        <div className="festival-dialog__rule" aria-hidden="true" />
        <p id="festival-description" className="festival-dialog__wish" lang="ta">{festivalCampaign.greetingTamil}</p>
        <p className="festival-dialog__wish festival-dialog__wish--english">{festivalCampaign.greetingEnglish}</p>
        <p className="festival-dialog__signature" lang="ta">{festivalCampaign.signatureTamil}</p>
        <button type="button" className="festival-dialog__continue" onClick={close}>தொடரவும் / Continue to Website <span aria-hidden="true">→</span></button>
      </div>
    </div>
  </div>;
}
