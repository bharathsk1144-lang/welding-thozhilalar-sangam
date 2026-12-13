import { useEffect, useState } from 'react';
import AppShell from '../components/AppShell.jsx';
import TamilDocument from '../components/TamilDocument.jsx';
import content from '../content/about-tamil.md?raw';
import { api, aboutMemberPhotoUrl } from '../api/client.js';
import { districtLabel } from '../api/districtLabel.js';

export default function AboutPage() {
  const [source, setSource] = useState(content);
  const [contact, setContact] = useState('');
  const [members, setMembers] = useState([]);
  useEffect(() => { api.websiteContent().then((value) => { if (value.aboutMarkdown) setSource(value.aboutMarkdown); setContact(value.aboutContact || ''); }).catch(() => {}); }, []);
  useEffect(() => { api.publicAboutMembers().then(setMembers).catch(() => {}); }, []);
  return <AppShell><section className="about-page"><TamilDocument source={source} tableOfContents />
    <section className="home-section about-members" aria-labelledby="about-members-title"><div className="section-heading"><div><p className="eyebrow">MEMBERS & RESPONSIBILITIES</p><h2 id="about-members-title"><span lang="ta">உறுப்பினர்கள் மற்றும் பொறுப்பாளர்கள்</span> <span className="about-members__heading-en">/ Members & Responsibilities</span></h2></div></div>
      <div className="about-members__grid">{members.map((member) => <article className="leadership-card" key={member.id}>
        <div className="leadership-card__portrait"><img src={aboutMemberPhotoUrl(member.photoUrl)} alt={`${member.name} portrait`} loading="lazy" /></div>
        <div className="leadership-card__copy"><h3>{member.name}</h3><p>{member.posting}</p>{member.district && <p>{districtLabel(member.district)}</p>}</div>
      </article>)}</div>
    </section>
    {contact && <section className="panel data-panel"><h2>Contact</h2><p className="content-contact">{contact}</p></section>}</section></AppShell>;
}
