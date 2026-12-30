import { useEffect, useState } from 'react';
import { branding } from '../config/branding.js';
import { activeFestivalPhase, festivalCampaign, festivalDismissalKey } from '../config/FestivalCampaignConfig.js';

export function useFestivalPhase() {
  const [phase, setPhase] = useState(() => activeFestivalPhase());
  useEffect(() => {
    const refresh = () => setPhase(activeFestivalPhase());
    const timer = setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  return phase;
}

export function festivalWasDismissed(location) {
  try { return sessionStorage.getItem(festivalDismissalKey(location)) === '1'; }
  catch { return false; }
}

export function dismissFestival(location) {
  try { sessionStorage.setItem(festivalDismissalKey(location), '1'); }
  catch { /* A private browser may disable session storage. */ }
}

export default function FestivalGreetingBanner({ location }) {
  const phase = useFestivalPhase();
  const [dismissed, setDismissed] = useState(() => festivalWasDismissed(location));
  if (!phase || dismissed || !festivalCampaign.displayLocations.includes(location)) return null;
  return <aside className={`festival-banner festival-banner--${location}`} aria-label="New Year and Pongal greetings">
    <div className="festival-banner__marks"><img src={branding.logo} alt="WTS official logo" width="50" height="50" loading="lazy" /><img src={branding.flag} alt="WTS official double flag" width="64" height="44" loading="lazy" /></div>
    <div className="festival-banner__copy"><span className="festival-banner__eyebrow">{phase.eyebrowEnglish}</span><strong>Happy New Year 2027 <i>&amp;</i> Happy Pongal</strong><span lang="ta">{phase.eyebrowTamil} · {festivalCampaign.signatureTamil}</span></div>
    <button type="button" className="festival-banner__close" aria-label="Dismiss festival greeting" onClick={() => { dismissFestival(location); setDismissed(true); }}>×</button>
  </aside>;
}
