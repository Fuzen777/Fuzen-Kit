export interface BottomDrawerState<Id> {
  selectedId: Id | null;
  open: boolean;
}

/** A click on a list row over a bottom drawer: another row opens it there, the same row again collapses or reopens it. */
export function nextBottomDrawerState<Id>(state: BottomDrawerState<Id>, clickedId: Id): BottomDrawerState<Id> {
  return { selectedId: clickedId, open: state.selectedId === clickedId ? !state.open : true };
}

/** Whether a side drawer has to cover the list, because the room left for it would be too narrow. */
export function isSideDrawerOverlay(containerWidth: number, drawerWidth: number, minListWidth: number): boolean {
  return containerWidth > 0 && containerWidth - drawerWidth < minListWidth;
}

/** The part being read: the last heading at or above the line, or the last part once scrolled to the end. */
export function findCurrentSection(tops: readonly number[], line: number, atEnd: boolean): number {
  if (tops.length === 0) return -1;
  if (atEnd) return tops.length - 1;
  let current = 0;
  tops.forEach((top, index) => {
    if (top <= line) current = index;
  });
  return current;
}
