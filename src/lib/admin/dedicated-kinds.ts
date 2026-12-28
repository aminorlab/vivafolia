// Names and starting values for the blocks of a dedicated page. Kept apart from dedicated.ts so the editor in the
// browser doesn't carry the server-side code with it.
/** Blocks the curator writes. `gallery` (Photos) arrives with the photo upload story. */
export const WRITTEN_KINDS = ['intro', 'stats', 'places', 'plan', 'faq', 'gallery'] as const;
export type WrittenKind = (typeof WRITTEN_KINDS)[number];
/** What each kind is called in the editor ("Add a block: Text, Numbers, …"). */
export const KIND_LABEL: Record<WrittenKind, string> = {
  intro: 'Text',
  stats: 'Numbers',
  places: 'Places',
  plan: 'Tips',
  faq: 'Questions',
  gallery: 'Photos',
};
export const DEFAULT_TITLE: Record<WrittenKind, string> = {
  intro: 'About',
  stats: 'At a glance',
  places: 'Where to go',
  plan: 'Good to know',
  faq: 'Questions',
  gallery: 'What it looks like',
};
export const emptyBody = (kind: WrittenKind): Record<string, unknown> =>
  ({
    intro: { paragraphs: [''], image: null, highlight: '' },
    stats: { items: [], source_url: '' },
    places: { items: [] },
    plan: { items: [] },
    faq: { include_auto: true, items: [] },
    gallery: { layout: 'mosaic', statement_heading: '', statement_text: '' },
  })[kind];
