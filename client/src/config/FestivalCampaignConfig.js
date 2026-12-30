export const festivalCampaign = Object.freeze({
  id: 'wts-new-year-pongal-2027',
  enabled: import.meta.env?.VITE_FESTIVAL_CAMPAIGN_ENABLED !== 'false',
  timeZone: 'Asia/Kolkata',
  startDate: '2026-12-29',
  endDateExclusive: '2027-01-18',
  displayLocations: Object.freeze(['home', 'member', 'admin']),
  dismissal: 'session',
  headingEnglish: 'Happy New Year 2027 & Happy Pongal',
  headingTamil: 'இனிய ஆங்கிலப் புத்தாண்டு 2027 மற்றும் பொங்கல் நல்வாழ்த்துகள்!',
  greetingTamil: 'அனைத்து வெல்டிங் தொழிலாளர்களுக்கும் அவர்களது குடும்பத்தினருக்கும் மகிழ்ச்சி, நல்ல ஆரோக்கியம், வளம் மற்றும் வெற்றி நிறைந்த புத்தாண்டாகவும், ஒற்றுமையும் செழிப்பும் நிறைந்த பொங்கல் திருநாளாகவும் அமைய எங்களது மனமார்ந்த வாழ்த்துகள்.',
  greetingEnglish: 'Wishing all welding workers and their families a joyful New Year filled with happiness, good health, prosperity and success. May this Pongal bring unity and abundance to every home.',
  signatureTamil: 'அன்புடன், வெல்டிங் தொழிலாளர் சங்கம்',
  phases: Object.freeze([
    Object.freeze({ id: 'advance', from: '2026-12-29', until: '2027-01-01', eyebrowEnglish: 'Advance wishes for New Year & Pongal', eyebrowTamil: 'புத்தாண்டு மற்றும் பொங்கல் முன்கூட்டிய வாழ்த்துகள்' }),
    Object.freeze({ id: 'new-year', from: '2027-01-01', until: '2027-01-11', eyebrowEnglish: 'A new year of strength, with Pongal ahead', eyebrowTamil: 'புத்தாண்டு வாழ்த்துகள் · பொங்கல் வரவேற்பு' }),
    Object.freeze({ id: 'pongal', from: '2027-01-11', until: '2027-01-18', eyebrowEnglish: 'Celebrating Pongal and the hands that build', eyebrowTamil: 'பொங்கல் திருநாள் நல்வாழ்த்துகள்' })
  ])
});

export function kolkataDateKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const value = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${value.year}-${value.month}-${value.day}`;
}

export function activeFestivalPhase(now = new Date(), campaign = festivalCampaign) {
  if (!campaign.enabled) return null;
  const day = kolkataDateKey(now);
  if (day < campaign.startDate || day >= campaign.endDateExclusive) return null;
  return campaign.phases.find((phase) => day >= phase.from && day < phase.until) || null;
}

export function festivalDismissalKey(location, campaign = festivalCampaign) {
  return `wts-festival:${campaign.id}:${location}`;
}
