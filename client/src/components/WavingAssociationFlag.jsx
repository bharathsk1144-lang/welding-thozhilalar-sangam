import { branding } from '../config/branding.js';

const segments = Array.from({ length: 16 }, (_, index) => index);

export default function WavingAssociationFlag() {
  return <span className="nav-admin__flag-wrap">
    <svg className="nav-admin__flag-wave" viewBox="0 0 480 360" role="img" aria-label="Official association flag waving" xmlns="http://www.w3.org/2000/svg">
      {segments.map((index) => <svg key={index} className="nav-admin__flag-segment"
        x={index * 30} y="0" width="30" height="360" viewBox={`${index * 30} 0 30 360`}
        style={{ '--wave-distance': `${index * 1.4}px`, animationDelay: `${index * -0.15}s` }}>
        <image href={branding.flag} x="0" y="0" width="480" height="360" />
      </svg>)}
    </svg>
    <img className="nav-admin__flag-static" src={branding.flag} alt="Official association flag" width="48" height="36" />
  </span>;
}
