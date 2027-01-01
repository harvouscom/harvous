/**
 * The pictures an email can have at the top: harvous.com's own backgrounds, each already faded out
 * with the Harvous icon on it. To add one, put its name here and run scripts/make-email-pictures.mjs.
 */
export const EMAIL_PICTURES = [
  { id: '072', name: 'Morning clouds' },
  { id: '045', name: 'Coral and blue' },
  { id: '053', name: 'Spring light' },
  { id: '077', name: 'Blue sky' },
  { id: '044', name: 'Green hills' },
  { id: '058', name: 'Green field' },
  { id: '051', name: 'Gold light' },
  { id: '050', name: 'Yellow haze' },
  { id: '047', name: 'River' },
  { id: '073', name: 'Orange clouds' },
  { id: '074', name: 'Evening sky' },
  { id: '060', name: 'Sunset field' },
  { id: '061', name: 'Mountain' },
  { id: '052', name: 'Teal and gold' },
  { id: '046', name: 'Red dusk' },
  { id: '059', name: 'Red and blue' },
  { id: '075', name: 'Teal strokes' },
  { id: '076', name: 'Violet strokes' },
] as const;

const DEFAULT = EMAIL_PICTURES[0].id;
export const isEmailPicture = (id: unknown): boolean => EMAIL_PICTURES.some((picture) => picture.id === id);

/** Absolute, because an email has no page to be relative to. */
export const emailPictureUrl = (id: string, site = 'https://app.harvous.com') => `${site}/images/email/${isEmailPicture(id) ? id : DEFAULT}.jpg`;
