export type Point = [x: number, y: number];
export type Rect = { x: number; y: number; w: number; d: number };
export type RoomTemplate = 'living' | 'office' | 'kitchen' | 'bedroom' | 'custom';
export type MarkType = 'door' | 'window' | 'socket' | 'light' | 'vent';
export type FurnitureKind = 'sofa' | 'shelf' | 'table' | 'chair' | 'cabinet' | 'desk' | 'bed' | 'other';
export type PurchaseType = 'new' | 'used' | 'tender';
export type DataSource = 'manual' | 'scan' | 'import';
export type Shape = 'rectangle' | 'oval';
export type FurnitureAsset = { name: string; data: string };
export type Layer = 'furniture' | 'marks' | 'passages' | 'background';

export type Mark = {
  id: string;
  type: MarkType;
  x: number;
  y: number;
  size: number;
  angle: number;
  side: number;
  source: DataSource;
  verified: boolean;
};

export type Furniture = Rect & {
  id: string;
  name: string;
  kind: FurnitureKind;
  h: number;
  angle: number;
  price: number;
  owned: boolean;
  productId: string;
  material: string;
  shape: Shape;
  source: DataSource;
  verified: boolean;
  clearance: number;
  photo?: string;
  modelAsset?: FurnitureAsset;
};

export type Product = {
  id: string;
  name: string;
  kind: FurnitureKind;
  category: string;
  subcategory: string;
  purpose: string;
  style: string;
  material: string;
  color: string;
  dimensions: { w: number; d: number; h: number };
  price: number;
  purchaseType: PurchaseType;
  shape: Shape;
  manufacturer: string;
  storeName: string;
  storeUrl: string;
  inStock: boolean;
  commercialProposalUrl: string | null;
  dataSource: DataSource;
  isVerified: boolean;
};

export type Room = {
  name: string;
  template: RoomTemplate;
  w: number;
  d: number;
  h: number;
  people: number;
  source: DataSource;
  verified: boolean;
  points: Point[];
  marks: Mark[];
};

export type Procurement = Record<'purpose' | 'owner' | 'article' | 'reason' | 'proposal', string>;
export type Background = Rect & { src: string; opacity: number };

export type Project = {
  version: 1;
  room: Room;
  items: Furniture[];
  mode: 'purchase' | 'simple';
  purchase: PurchaseType;
  budget: number;
  itemBudget: number;
  material: string;
  minPass: number;
  wishes: string;
  tender: Procurement;
  background: Background | null;
  layers: Record<Layer, boolean>;
};

export type Selection = { type: 'item' | 'mark'; id: string };
export type Passage = Rect & { width: number; warning: boolean };
export type LayoutIssue = {
  kind: 'wall' | 'door' | 'collision' | 'drawer' | 'passage' | 'socket' | 'mark';
  text: string;
  itemIds: string[];
  markId?: string;
};
export type LayoutChecks = { issues: LayoutIssue[]; passages: Passage[] };
