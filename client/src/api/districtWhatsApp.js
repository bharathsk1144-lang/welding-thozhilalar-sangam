export function hasUsableDistrictWhatsAppLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'chat.whatsapp.com' &&
      /^\/[A-Za-z0-9_-]{8,}$/.test(url.pathname) &&
      !url.pathname.toLowerCase().startsWith('/replace-with-') &&
      !url.search && !url.hash;
  } catch { return false; }
}
