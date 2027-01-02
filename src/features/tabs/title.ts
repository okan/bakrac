/** Unnamed tabs are numbered from the left: Untitled 1, Untitled 2, … */
export function untitledTabTitle(index: number): string {
  return `Untitled ${index + 1}`;
}

export function tabDisplayTitle(tab: { title: string; titleLocked: boolean }, index: number): string {
  return tab.titleLocked ? tab.title : untitledTabTitle(index);
}
