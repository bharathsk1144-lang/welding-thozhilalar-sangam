import { officeBearers } from '../config/branding.js';

export default function LeadershipSection() {
  return <section className="leadership home-section" aria-labelledby="leadership-title" id="leadership">
    <div className="section-heading">
      <div><p className="eyebrow">OUR LEADERSHIP</p><h2 id="leadership-title" lang="ta">மாநில நிர்வாகிகள்</h2></div>
      <p>Meet the state officers of Welding Thozhilalar Sangam.</p>
    </div>
    <div className="leadership-grid">
      {officeBearers.map(({ officer, name, roleTamil, roleEnglish, photo }) =>
        <article className="leadership-card" key={officer}>
          <div className="leadership-card__portrait"><img src={photo} alt={`${name}, ${roleEnglish}`} loading="lazy" decoding="async" width="620" height="637" /></div>
          <div className="leadership-card__copy"><span>{roleEnglish}</span><h3 lang="ta">{name}</h3><p lang="ta">{roleTamil}</p></div>
        </article>
      )}
    </div>
  </section>;
}
