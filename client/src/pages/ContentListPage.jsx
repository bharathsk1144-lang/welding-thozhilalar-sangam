import { useEffect, useState } from 'react';
import AppShell from '../components/AppShell.jsx';
import { api, aboutMemberPhotoUrl } from '../api/client.js';
import { districtLabel } from '../api/districtLabel.js';
import ContentImage from '../components/ContentImage.jsx';
import { activeGalleryItems, approvedGalleryPortrait } from '../config/memberGallery.js';

export default function ContentListPage({ section }) {
  const [items, setItems] = useState([]);
  const [members, setMembers] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api.websiteContent().then((content) => {
      if (active) setItems(section === 'gallery' ? activeGalleryItems(content.gallery) : content[section] || []);
    }).catch(() => { if (active) setError('Gallery content is temporarily unavailable.'); });
    if (section === 'gallery') api.publicAboutMembers().then((profiles) => {
      if (active) setMembers(profiles.filter((member) => approvedGalleryPortrait(member.photoUrl)));
    }).catch(() => { if (active) setError('Member portraits are temporarily unavailable.'); });
    return () => { active = false; };
  }, [section]);
  return <AppShell><section className="home-section"><p className="eyebrow">Welding Thozhilalar Sangam</p><h1>{section === 'gallery' ? 'Gallery' : 'Products'}</h1>
    <div className="website-items">{[...items].sort((a, b) => a.order - b.order).map((item) =>
      <article className="panel" key={item.id}>{item.imagePath && <ContentImage path={item.imagePath} alt={item.title} />}<h2>{item.title}</h2><p>{item.description}</p></article>)}
      {section === 'gallery' && members.map((member) => <article className="panel gallery-member-card" key={member.id}>
        <img src={aboutMemberPhotoUrl(member.photoUrl)} alt={`${member.name} portrait`} loading="lazy" />
        <h2>{member.name}</h2><p>{member.posting}</p>{member.district && <p>{districtLabel(member.district)}</p>}
      </article>)}
    </div>{error && <p role="alert">{error}</p>}{items.length === 0 && members.length === 0 && !error && <p>Information will be added here by the association.</p>}</section></AppShell>;
}
