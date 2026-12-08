export function districtLabel(name) {
  return /^sivaganga$/i.test(name || '') ? 'Sivagangai' : name;
}
