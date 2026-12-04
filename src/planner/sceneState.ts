import type { Furniture, LayoutChecks, Project, Selection } from './types';

export type SceneState = {
  project: Pick<Project, 'room' | 'items' | 'layers'>;
  checks: LayoutChecks;
  selection: Selection | null;
  zoom: number;
  cameraReset: number;
  selectItem: (id: string | null) => void;
  placeItem: (item: Furniture) => void;
  openItem: (id: string) => void;
  showPlan: () => void;
};
