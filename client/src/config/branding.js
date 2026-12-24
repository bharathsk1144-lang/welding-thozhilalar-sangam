// Client-maintained organization content. Empty values are intentionally not invented.
const approvedOfficeEmail = 'weldingthozhilargalsangam@gmail.com';

export const officeBearers = Object.freeze([
  Object.freeze({ officer: 'president', name: 'A. முரளிதரன்', roleTamil: 'மாநில தலைவர்', roleEnglish: 'State President', photo: '/images/officers/state-president.png' }),
  Object.freeze({ officer: 'secretary', name: 'K. சங்கர்', roleTamil: 'மாநில பொதுச் செயலாளர்', roleEnglish: 'State General Secretary', photo: '/images/officers/state-general-secretary.png' }),
  Object.freeze({ officer: 'treasurer', name: 'S. விக்னேஷ்', roleTamil: 'மாநில பொருளாளர்', roleEnglish: 'State Treasurer', photo: '/images/officers/state-treasurer.png' })
]);

export const createBranding = (env = {}) => Object.freeze({
  logo: '/wts-logo-client-transparent.png',
  flag: '/images/wts-official-flag-artwork.png',
  nameTamil: 'வெல்டிங் தொழிலாளர்கள் சங்கம்',
  nameEnglish: 'Welding Thozhilalar Sangam',
  officeAddress: env.VITE_WTS_OFFICE_ADDRESS?.trim() || '146 C1, Velayudha Nagar, T. Palur Main Road\nJayankondam, Ariyalur District – 621802',
  instagramId: env.VITE_WTS_INSTAGRAM_ID?.trim() || '@welding_thozhilalargal_sangam',
  facebookId: env.VITE_WTS_FACEBOOK_ID?.trim() || 'வெல்டிங் தொழிலாளர்கள் சங்கம்',
  youtubeUrl: env.VITE_WTS_YOUTUBE_URL?.trim() || 'https://www.youtube.com/@WeldingThozhilalargalSangam',
  websiteUrl: env.VITE_WTS_WEBSITE_URL?.trim() || 'https://www.weldingthozhilalarsangam.com',
  phone: '8940456060',
  phoneSecondary: '8110868818',
  email: approvedOfficeEmail,
  officeHours: '',
  foundedOn: '',
  history: '',
  founder: '',
  achievements: ''
});

export const branding = createBranding(import.meta.env);

export const officeAddressText = (address = branding.officeAddress) => address?.trim() || 'Office address awaiting confirmation';
export const organizationContactRows = (settings = branding) => [
  { label: 'Instagram', value: settings.instagramId?.trim() || 'To be updated' },
  { label: 'Facebook', value: settings.facebookId?.trim() || 'To be updated' },
  { label: 'YouTube', value: settings.youtubeUrl?.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, '') || 'To be updated' },
  { label: 'Website', value: settings.websiteUrl.replace(/^https?:\/\//i, '').replace(/\/$/, '') }
];
