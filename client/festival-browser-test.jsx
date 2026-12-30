import React from 'react';
import { createRoot } from 'react-dom/client';
import FestivalWelcomeModal from './src/components/FestivalWelcomeModal.jsx';
import FestivalGreetingBanner from './src/components/FestivalGreetingBanner.jsx';
import './src/styles.css';
import './src/styles/redesign.css';
import './src/styles/festival-greetings.css';
const bannerLocation = new URLSearchParams(location.search).get('banner');
createRoot(document.getElementById('root')).render(bannerLocation
  ? <FestivalGreetingBanner location={bannerLocation} /> : <FestivalWelcomeModal />);
setTimeout(() => {
  const box = (selector) => { const rect = document.querySelector(selector)?.getBoundingClientRect(); return rect && { left: rect.left, right: rect.right, width: rect.width }; };
  document.getElementById('result').textContent = JSON.stringify({ innerWidth, scrollWidth: document.documentElement.scrollWidth, overlay: box('.festival-overlay'), dialog: box('.festival-dialog'), content: box('.festival-dialog__content'), brand: box('.festival-dialog__brand'), flag: box('.festival-dialog__flag'), close: box('.festival-dialog__close') });
}, 1000);
