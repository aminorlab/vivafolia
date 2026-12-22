// The eight category drawings and colours (the same as the categories table), for pages that are built ahead of time and
// so can't read the database: About, and later List your event. If a category's drawing changes in the admin, update it here too.
export interface CategoryArt {
  id: string;
  label: string;
  bg: string;
  ink: string;
  /** What goes inside <svg viewBox="0 0 48 48">. */
  svg: string;
}

export const CATEGORY_ART: Record<string, CategoryArt> = {
  lights: {
    id: 'lights',
    label: 'Lights',
    bg: '#244B50',
    ink: '#FFFFFF',
    svg: '<path d="M4 14 Q24 30 44 14" fill="none" stroke="#3E6B70" stroke-width="1.6"></path><g fill="#F3BA96"><circle cx="11" cy="21" r="3.2"></circle><circle cx="20" cy="25" r="3.2"></circle><circle cx="29" cy="25" r="3.2"></circle><circle cx="38" cy="21" r="3.2"></circle></g><path d="M4 30 Q24 46 44 30" fill="none" stroke="#3E6B70" stroke-width="1.6"></path><g fill="#F6CDB2"><circle cx="15" cy="39" r="2.6"></circle><circle cx="33" cy="39" r="2.6"></circle></g>',
  },
  street: {
    id: 'street',
    label: 'Street',
    bg: '#D95D45',
    ink: '#FFFFFF',
    svg: '<path d="M2 10 Q24 22 46 10" fill="none" stroke="#F8EBDD" stroke-width="1.6"></path><g fill="#F8EBDD"><path d="M8 13l4 12 4-11z"></path><path d="M20 16l4 12 4-12z"></path><path d="M32 14l4 11 4-12z"></path></g><g fill="#F3BA96"><circle cx="12" cy="38" r="2"></circle><circle cx="26" cy="42" r="2"></circle><circle cx="38" cy="36" r="2"></circle></g>',
  },
  heritage: {
    id: 'heritage',
    label: 'Heritage',
    bg: '#F8EBDD',
    ink: '#244B50',
    svg: '<path d="M24 3v5" stroke="#D95D45" stroke-width="2" stroke-linecap="round"></path><path d="M9 17 Q24 6 39 17Z" fill="#D95D45"></path><rect x="15" y="17" width="18" height="7" fill="#E98243"></rect><path d="M5 29 Q24 18 43 29Z" fill="#D95D45"></path><rect x="11" y="29" width="26" height="11" fill="#E98243"></rect><rect x="21" y="32" width="6" height="8" rx="3" fill="#244B50"></rect><rect x="4" y="40" width="40" height="3" rx="1.5" fill="#244B50"></rect>',
  },
  cultural: {
    id: 'cultural',
    label: 'Cultural',
    bg: '#286C70',
    ink: '#FFFFFF',
    svg: '<rect x="12" y="14" width="24" height="24" rx="4" fill="#F3BA96"></rect><path d="M12 22h24M12 30h24" stroke="#D95D45" stroke-width="2"></path><path d="M18 14l6 8 6-8M18 38l6-8 6 8" fill="none" stroke="#244B50" stroke-width="1.6"></path><path d="M8 8l8 6M40 8l-8 6" stroke="#F8EBDD" stroke-width="2.5" stroke-linecap="round"></path>',
  },
  music: {
    id: 'music',
    label: 'Music',
    bg: '#E98243',
    ink: '#FFFFFF',
    svg: '<g fill="#F8EBDD"><circle cx="15" cy="34" r="5"></circle><circle cx="33" cy="30" r="5"></circle></g><path d="M20 34V12l18-4v22" fill="none" stroke="#F8EBDD" stroke-width="3"></path><path d="M20 17l18-4" stroke="#F8EBDD" stroke-width="3"></path>',
  },
  fire: {
    id: 'fire',
    label: 'Fire',
    bg: '#1B3A3E',
    ink: '#FFFFFF',
    svg: '<path d="M24 5c8 9 12 16 12 24a12 12 0 0 1-24 0c0-6 3-10 7-14 0 5 2 8 5 9-2-6 0-12 0-19z" fill="#E98243"></path><path d="M24 23c4 5 6 8 6 12a6 6 0 0 1-12 0c0-4 2-7 6-12z" fill="#F3BA96"></path><g fill="#D95D45"><circle cx="10" cy="12" r="1.8"></circle><circle cx="39" cy="9" r="1.8"></circle><circle cx="41" cy="22" r="1.3"></circle><circle cx="7" cy="26" r="1.3"></circle></g>',
  },
  food: {
    id: 'food',
    label: 'Food',
    bg: '#F3BA96',
    ink: '#244B50',
    svg: '<g fill="none" stroke="#FFFEFC" stroke-width="2.2" stroke-linecap="round"><path d="M15 6c-3 3 3 5 0 9"></path><path d="M23 4c-3 3 3 5 0 9"></path></g><path d="M34 4 L29 21 M41 6 L33 21" stroke="#244B50" stroke-width="2.2" stroke-linecap="round"></path><path d="M5 21h38c0 10-8 18-19 18S5 31 5 21z" fill="#D95D45"></path><path d="M9 27h30" stroke="#E98243" stroke-width="2"></path><rect x="16" y="39" width="16" height="3" rx="1.5" fill="#244B50"></rect>',
  },
  seasonal: {
    id: 'seasonal',
    label: 'Seasonal',
    bg: '#D4E1E0',
    ink: '#244B50',
    svg: '<g fill="#D95D45"><circle cx="14" cy="9" r="4"></circle><circle cx="20" cy="14" r="4"></circle><circle cx="18" cy="21" r="4"></circle><circle cx="10" cy="21" r="4"></circle><circle cx="8" cy="14" r="4"></circle></g><circle cx="14" cy="16" r="3" fill="#F3BA96"></circle><g stroke="#286C70" stroke-width="2" stroke-linecap="round"><path d="M36 15v18M27 24h18M29.6 17.6l12.8 12.8M42.4 17.6l-12.8 12.8"></path></g><path d="M7 43c2-9 9-13 17-13-1 8-8 13-17 13z" fill="#E98243"></path><path d="M8 42l11-8" stroke="#D4E1E0" stroke-width="1.4"></path>',
  },
};
