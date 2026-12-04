import type { Mark, Point, Room } from './types';

type Wall = { start: Point; direction: Point; length: number; outward: Point };
type Opening = { from: number; to: number; bottom: number; top: number; glass: boolean };
type WallPanel = { from: number; to: number; bottom: number; top: number; glass: boolean };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function buildSceneWalls(room: Room) {
  const edges = room.points.map((point, index) => [point, room.points[(index + 1) % room.points.length]] as const);
  const winding = Math.sign(edges.reduce((area, [[x, y], [u, v]]) => area + x * v - y * u, 0));
  const walls = edges.flatMap(([start, end]): Wall[] => {
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (length < 0.1) return [];
    const direction: Point = [(end[0] - start[0]) / length, (end[1] - start[1]) / length];
    return [{ start, direction, length, outward: [direction[1] * winding, -direction[0] * winding] }];
  });

  const openings = walls.map(() => [] as Opening[]);
  for (const mark of room.marks) {
    if (mark.type !== 'door' && mark.type !== 'window') continue;
    const match = findOpening(mark, walls);
    if (!match) continue;
    const glass = mark.type === 'window';
    const bottom = glass ? Math.min(85, room.h * 0.4) : 0;
    const top = glass ? Math.min(205, room.h - 10) : Math.min(210, room.h - 5);
    openings[match.wallIndex].push({ from: match.from, to: match.to, bottom, top, glass });
  }

  return walls.map((wall, index) => ({
    ...wall,
    panels: sliceWall(wall.length, room.h, openings[index]),
  }));
}

function findOpening(mark: Mark, walls: Wall[]) {
  const angle = mark.angle * Math.PI / 180;
  const angles = mark.type === 'door' ? [angle, angle + mark.side * Math.PI / 2] : [angle];
  let nearest: { wallIndex: number; from: number; to: number; error: number } | undefined;

  for (const [wallIndex, wall] of walls.entries()) {
    const [dx, dy] = wall.direction;
    const x = mark.x - wall.start[0], y = mark.y - wall.start[1];
    const anchor = x * dx + y * dy;
    const separation = Math.abs(x * dy - y * dx);
    if (separation > 12 || anchor < -12 || anchor > wall.length + 12) continue;

    for (const orientation of angles) {
      const alignment = Math.cos(orientation) * dx + Math.sin(orientation) * dy;
      if (Math.abs(alignment) < 0.95) continue;
      const end = anchor + Math.sign(alignment) * mark.size;
      const from = clamp(Math.min(anchor, end), 0, wall.length);
      const to = clamp(Math.max(anchor, end), 0, wall.length);
      if (to - from < Math.min(mark.size * 0.7, 25)) continue;
      const error = separation + (1 - Math.abs(alignment)) * mark.size + mark.size - (to - from);
      if (!nearest || error < nearest.error) nearest = { wallIndex, from, to, error };
    }
  }
  return nearest;
}

function sliceWall(length: number, height: number, openings: Opening[]): WallPanel[] {
  const cuts = [...new Set([0, length, ...openings.flatMap(opening => [opening.from, opening.to])])].sort((a, b) => a - b);
  return cuts.slice(1).flatMap((to, index) => {
    const from = cuts[index];
    const at = (from + to) / 2;
    const spans = openings.filter(o => o.from <= at && o.to >= at).sort((a, b) => a.bottom - b.bottom);
    const panels: WallPanel[] = [];
    let y = 0;
    for (const opening of spans) {
      if (opening.bottom > y) panels.push({ from, to, bottom: y, top: opening.bottom, glass: false });
      if (opening.glass && opening.top > y) {
        panels.push({ from, to, bottom: Math.max(y, opening.bottom), top: opening.top, glass: true });
      }
      y = Math.max(y, opening.top);
    }
    if (height > y) panels.push({ from, to, bottom: y, top: height, glass: false });
    return panels;
  });
}
