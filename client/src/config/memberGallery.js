// Exact IDs of the three retired member-photo entries in the production gallery.
// Preserve every other website-content item, including future event photos.
const replacedMemberGalleryIds = new Set([
  '4014ebe8-47a0-45f7-ad68-99775542b77e',
  '9e44e58b-10b0-41d2-8fcc-eba27d212eb2',
  'f1eb8776-f15d-4a77-8018-5e371f4c0dbd'
]);

export const activeGalleryItems = (items = []) => items.filter((item) => !replacedMemberGalleryIds.has(item.id));
export const approvedGalleryPortrait = (path) => /^\/images\/about-members\/p[1-8]\.png$/.test(path || '');
