// The header's destination picker and the landing page's "where" word are one choice. They never import each
// other: they talk through two window events (and a note of the latest state, for whichever loads second).
import type { Where } from './landing-view';

export const WHERE_EVENT = 'vf-where'; // landing page -> picker: "the place changed"
export const PICK_EVENT = 'vf-pick'; // picker -> landing page: "the visitor chose this place"

export interface WhereDetail {
  where: Where;
  label: string; // 'Japan', or 'All destinations'
}

type Stash = { __vfWhere?: WhereDetail };

export function announceWhere(detail: WhereDetail): void {
  (window as unknown as Stash).__vfWhere = detail;
  window.dispatchEvent(new CustomEvent<WhereDetail>(WHERE_EVENT, { detail }));
}

export function lastWhere(): WhereDetail | undefined {
  return (window as unknown as Stash).__vfWhere;
}

export function requestPick(where: Where): void {
  window.dispatchEvent(new CustomEvent<{ where: Where }>(PICK_EVENT, { detail: { where } }));
}
