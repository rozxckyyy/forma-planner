"use client";

import { Canvas, extend, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Group, OrthographicCamera, Plane, Shape, Vector2, Vector3 } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { footprint, furniturePlacementProblem } from "../src/planner/geometryEngine";
import { roomBounds } from "../src/planner/model";
import { buildSceneWalls } from "../src/planner/sceneGeometry";
import { decodeFurnitureAsset } from "../src/planner/furnitureAsset";
import { loadFurnitureModel } from "../src/planner/furnitureAssetLoader";
import type { SceneState } from "../src/planner/sceneState";
import type { Furniture, Point } from "../src/planner/types";

type Vector = [number, number, number];
type Surface = { color: string; roughness: number; metalness: number };
type Part = { position: Vector; size: Vector; surface: Surface; shape: "box" | "oval" | "leg" };
const soft = (color: string): Surface => ({ color, roughness: 0.96, metalness: 0 });
const finish = (color: string): Surface => ({ color, roughness: 0.55, metalness: 0 });
const metal = (color: string): Surface => ({ color, roughness: 0.42, metalness: 0.45 });
const oak = finish("#bd925f");
const walnut = finish("#7d5741");
const steel = metal("#53565a");
const linen = soft("#eee6d9");

const catalogFinishes: Record<number, Surface> = {
  1: soft("#738065"), 2: oak, 3: finish("#d0ab78"), 4: soft("#ae9e8d"),
  5: finish("#eee9e0"), 6: finish("#c9a780"), 7: soft("#6b7252"), 8: finish("#c7b69a"),
  9: finish("#c4a477"), 10: soft("#878b8b"), 11: metal("#a9abac"), 12: finish("#505256"),
  13: soft("#454a50"), 14: metal("#798086"), 15: finish("#bf8f63"), 16: finish("#c4a477"),
  17: finish("#e8e2d4"), 18: finish("#eae7e2"), 19: metal("#393b3e"), 20: oak,
  21: finish("#77726c"), 22: finish("#edebe2"), 23: finish("#c7b69a"), 24: walnut,
};
type Wall = ReturnType<typeof buildSceneWalls>[number];
type Pointer = ThreeEvent<PointerEvent>;
// Scene fits its own frustum in meters. Canvas measurements only resize the renderer.
const sceneCamera = {near: 0.01, far: 300, manual: true};
const FurnitureRoundedBox = extend(RoundedBoxGeometry);
const floorPlane = new Plane(new Vector3(0, 1, 0), 0);
const snap = (value: number) => Math.round(value / 5) * 5;

function WallMesh({ wall }: { wall: Wall }) {
  const full = useRef<Group>(null);
  const cut = useRef<Group>(null);
  const [x, z] = wall.start;
  const [dx, dz] = wall.direction;

  useFrame(({ camera }) => {
    const near = (camera.position.x - (x + dx * wall.length / 2) / 100) * wall.outward[0] +
      (camera.position.z - (z + dz * wall.length / 2) / 100) * wall.outward[1] > 0;
    if (full.current) full.current.visible = !near;
    if (cut.current) cut.current.visible = near;
  });

  return (
    <group position={[x / 100, 0, z / 100]} rotation={[0, -Math.atan2(dz, dx), 0]}>
      <group ref={full}>
        {wall.panels.map(({ from, to, bottom, top, glass }, index) => (
          <mesh key={index} position={[(from + to) / 200, (bottom + top) / 200, 0]} castShadow={!glass} receiveShadow>
            <boxGeometry args={[(to - from) / 100, (top - bottom) / 100, glass ? 0.035 : 0.12]} />
            <meshStandardMaterial color={glass ? "#8ab5bc" : "#efeee6"} transparent={glass} opacity={glass ? 0.43 : 1} depthWrite={!glass} roughness={glass ? 0.25 : 0.92} />
          </mesh>
        ))}
      </group>
      <group ref={cut} visible={false}>
        {wall.panels.filter(panel => !panel.glass && panel.bottom === 0).map(({ from, to, top }, index) => (
          <mesh key={index} position={[(from + to) / 200, Math.min(top, 12) / 200, 0]} receiveShadow>
            <boxGeometry args={[(to - from) / 100, Math.min(top, 12) / 100, 0.12]} />
            <meshStandardMaterial color="#d5d9cd" />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function furnitureParts(item: Pick<Furniture, "w" | "h" | "d" | "kind" | "productId" | "material" | "shape">): Part[] {
  const variant = Number(item.productId.match(/^(?:new|used|tender)-(\d+)$/)?.[1]);
  const frame = /металл/i.test(item.material) ? steel : oak;
  const upholstery = /ткань/i.test(item.material) || item.kind === "sofa";
  const body = catalogFinishes[variant] ?? (upholstery ? soft("#859278") : frame);
  const part = (size: Vector, position: Vector, surface = body, shape: Part["shape"] = "box"): Part => ({
    size: [size[0] * item.w / 100, size[1] * item.h / 100, size[2] * item.d / 100],
    position: [position[0] * item.w / 100, position[1] * item.h / 100, position[2] * item.d / 100],
    surface,
    shape,
  });
  const legs = (height: number, surface = frame, width = 0.072, xOffset = 0.39, zOffset = 0.38) =>
    [-1, 1].flatMap(x => [-1, 1].map(z => part([width, height, width], [x * xOffset, height / 2, z * zOffset], surface, "leg")));
  const oval = item.shape === "oval" ? "oval" : "box";

  switch (item.kind) {
    case "sofa": {
      const seats = item.w >= 200 ? 3 : 2;
      const arm = variant === 4 ? 0.18 : 0.125;
      const space = 1 - arm * 2;
      return [
        ...legs(0.13, walnut, 0.058),
        part([1, 0.22, 1], [0, 0.24, 0]),
        part([space, 0.62, 0.17], [0, 0.69, -0.415]),
        ...[-1, 1].map(side => part([arm, 0.40, 0.93], [side * (0.5 - arm / 2), 0.54, 0.02])),
        ...Array.from({ length: seats }, (_, index) => {
          const x = (index + 0.5) * space / seats - space / 2;
          const width = space / seats - 0.012;
          return [
            part([width, 0.14, 0.76], [x, 0.42, 0.105]),
            part([width, 0.40, 0.18], [x, 0.72, -0.275]),
          ];
        }).flat(),
      ];
    }
    case "table":
      return [
        part([1, 0.085, 1], [0, 0.9575, 0], body, oval),
        ...(variant === 6
          ? [
              part([0.56, 0.065, 0.56], [0, 0.0325, 0], walnut, "oval"),
              part([0.21, 0.88, 0.21], [0, 0.48, 0], walnut, "oval"),
            ]
          : [
              part([0.8, 0.10, 0.70], [0, 0.88, 0], body, oval),
              ...legs(0.86, frame, 0.095, 0.35, 0.23),
            ]),
      ];
    case "desk": {
      const support = variant === 12 ? steel : metal("#6b655c");
      return [
        part([1, 0.055, 1], [0, 0.9725, 0], body, oval),
        ...[-1, 1].flatMap(side => [
          ...[-1, 1].map(z => part([0.041, 0.92, 0.075], [side * 0.434, 0.46, z * 0.419], support)),
          part([0.042, 0.045, 0.90], [side * 0.434, 0.08, 0], support),
        ]),
        part([0.86, 0.095, 0.05], [0, 0.87, -0.425], support),
        part([0.23, 0.09, 0.68], [0.264, 0.895, 0.13], body),
        part([0.10, 0.019, 0.02], [0.264, 0.898, 0.48], steel),
      ];
    }
    case "chair": {
      const office = variant === 10 || variant === 13;
      const padded = office || variant === 7 || upholstery;
      const support = office || variant === 19 ? steel : frame;
      const base = office
        ? [
            part([0.13, 0.4, 0.13], [0, 0.23, 0], steel, "oval"),
            part([0.88, 0.06, 0.12], [0, 0.09, 0], steel),
            part([0.12, 0.06, 0.85], [0, 0.09, 0], steel),
            ...[-1, 1].flatMap(side => [
              part([0.13, 0.085, 0.13], [side * 0.405, 0.043, 0], steel, "oval"),
              part([0.13, 0.085, 0.13], [0, 0.043, side * 0.39], steel, "oval"),
            ]),
          ]
        : legs(0.48, support, 0.085);
      return [
        ...base,
        part([0.90, 0.075, 0.88], [0, 0.488, 0.042], support),
        part([0.90, padded ? 0.10 : 0.045, 0.86], [0, 0.548, 0.045], body),
        ...[-1, 1].map(side => part([0.10, 0.50, 0.102], [side * 0.366, 0.74, -0.415], support)),
        ...(padded
          ? [part([0.83, 0.37, 0.18], [0, 0.815, -0.409], body)]
          : [0.77, 0.89, 0.967].map(y => part([0.82, 0.066, 0.105], [0, y, -0.422], body))),
        ...(office || variant === 7 ? [-1, 1].flatMap(side => [
          part([0.08, 0.19, 0.11], [side * 0.446, 0.62, 0.13], support),
          part([0.108, 0.048, 0.51], [side * 0.446, 0.718, 0.02], body),
        ]) : []),
      ];
    }
    case "shelf": {
      const cubbies = variant === 5;
      const supports = cubbies
        ? [-1, 0, 1].map(side => part([0.045, 1, 1], [side * 0.4775, 0.5, 0], body))
        : [-1, 1].flatMap(x => [-1, 1].map(z => part([0.055, 1, 0.105], [x * 0.464, 0.5, z * 0.447], body)));
      return [
        ...supports,
        ...[0.055, 0.29, 0.52, 0.755, 0.975].map(y => part([0.96, 0.045, 1], [0, y, 0], body)),
        ...(variant === 14 ? [part([0.89, 0.92, 0.035], [0, 0.51, -0.475], steel)] : []),
      ];
    }
    case "bed":
      return [
        ...legs(0.17, frame, 0.08),
        part([1, 0.17, 1], [0, 0.23, 0]),
        part([1, 0.89, 0.077], [0, 0.555, -0.459], body),
        part([0.94, 0.14, 0.90], [0, 0.384, 0.016], linen),
        part([0.95, 0.07, 0.65], [0, 0.48, 0.143], soft("#809b91")),
        part([0.965, 0.091, 0.167], [0, 0.483, 0.374], soft("#647f75")),
        ...[-1, 1].map(side => part([0.38, 0.10, 0.215], [side * 0.221, 0.486, -0.282], linen)),
      ];
    case "cabinet": {
      const drawerUnit = variant === 24 || variant === 22;
      const count = drawerUnit ? 3 : 2;
      return [
        ...legs(0.10, variant === 11 ? steel : walnut, 0.075),
        part([1, 0.85, 0.92], [0, 0.52, -0.04], body),
        part([1, 0.055, 1], [0, 0.9725, 0], body),
        ...Array.from({ length: count }, (_, index) => {
          const x = drawerUnit ? 0 : (index - 0.5) * 0.47;
          const y = drawerUnit ? 0.24 + index * 0.27 : 0.52;
          return [
            part([drawerUnit ? 0.94 : 0.454, drawerUnit ? 0.249 : 0.82, 0.054], [x, y, 0.449], body),
            part([drawerUnit ? 0.25 : 0.043, drawerUnit ? 0.033 : 0.125, 0.028],
              [drawerUnit ? 0 : x * 0.35, y + (drawerUnit ? 0.05 : 0.07), 0.484], steel),
          ];
        }).flat(),
      ];
    }
    default:
      return [
        part([0.93, 0.11, 0.93], [0, 0.055, 0], frame, oval),
        part([1, 0.88, 1], [0, 0.56, 0], body, oval),
      ];
  }
}

function FurnitureMesh({ item, selected, invalid, handlers }: {
  item: Furniture;
  selected: boolean;
  invalid: boolean;
  handlers: {
    onPointerDown: (event: Pointer) => void;
    onPointerMove: (event: Pointer) => void;
    onPointerUp: (event: Pointer) => void;
    onPointerCancel: () => void;
    onLostPointerCapture: () => void;
    onDoubleClick: (event: ThreeEvent<MouseEvent>) => void;
  };
}) {
  const rect = footprint(item);
  const { w, h, d, kind, productId, material, shape } = item;
  const parts = useMemo(() => furnitureParts({ w, h, d, kind, productId, material, shape }), [w, h, d, kind, productId, material, shape]);
  const asset = item.modelAsset?.data;
  const [imported, setImported] = useState<{ asset: string; model: Awaited<ReturnType<typeof loadFurnitureModel>> }>();
  useEffect(() => {
    setImported(undefined);
    if (!asset) return;
    let active = true;
    let loaded: Awaited<ReturnType<typeof loadFurnitureModel>> | undefined;
    Promise.resolve().then(() => loadFurnitureModel(decodeFurnitureAsset(asset))).then(model => {
      if (!active) { model.dispose(); return; }
      loaded = model;
      setImported({ asset, model });
    }).catch(() => {});
    return () => { active = false; loaded?.dispose(); };
  }, [asset]);
  const model = imported?.asset === asset ? imported?.model : undefined;
  const color = invalid ? "#bf715c" : "#32694f";
  return (
    <group position={[(rect.x + rect.w / 2) / 100, 0, (rect.y + rect.d / 2) / 100]} rotation={[0, -item.angle * Math.PI / 180, 0]} {...handlers}>
      {model ? (
        <group scale={[w / 100 / model.size.x, h / 100 / model.size.y, d / 100 / model.size.z]}>
          <group position={model.offset}>
            <primitive object={model.scene} />
          </group>
        </group>
      ) : parts.map(({ position, size, surface, shape }, index) => {
        const radius = Math.min(...size) * (surface.roughness > 0.9 ? 0.36 : 0.13);
        const round = shape !== "box";
        return (
          <mesh key={index} position={position} scale={round ? size : undefined} castShadow receiveShadow>
            {round
              ? <cylinderGeometry args={[0.5, shape === "leg" ? 0.34 : 0.5, 1, shape === "leg" ? 10 : 40]} />
              : <FurnitureRoundedBox args={[...size, 1, radius]} />}
            <meshStandardMaterial {...surface} color={invalid ? "#c47e6c" : surface.color} />
          </mesh>
        );
      })}
      {(selected || invalid) && (
        <mesh position={[0, 0.014, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[w / 100 + 0.045, d / 100 + 0.045, 1]}>
          {shape === "oval" ? <circleGeometry args={[0.5, 40]} /> : <planeGeometry args={[1, 1]} />}
          <meshBasicMaterial color={color} opacity={0.38} transparent depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

type Drag = { item: Furniture; start: Point; preview: Furniture; pointer: number };

function Scene({ state }: { state: SceneState }) {
  const { project, checks, selection, zoom, cameraReset, openItem, placeItem, selectItem } = state;
  const { camera, gl, invalidate, size } = useThree();
  const controls = useRef<OrbitControls>(null);
  const drag = useRef<Drag | null>(null);
  const hit = useMemo(() => new Vector3(), []);
  const [preview, setPreview] = useState<Furniture | null>(null);
  const [placementError, setPlacementError] = useState("");
  const walls = useMemo(() => buildSceneWalls(project.room), [project.room]);
  const { points } = project.room;
  const floor = useMemo(() => points.length ? new Shape(points.map(([x, y]) => new Vector2(x / 100, -y / 100))) : null, [points]);
  const { minX, minY, maxX, maxY } = roomBounds(project.room);
  const centerX = (minX + maxX) / 200, centerZ = (minY + maxY) / 200;
  const ceiling = project.room.h / 100;
  const span = Math.hypot((maxX - minX) / 100, (maxY - minY) / 100, ceiling);

  useLayoutEffect(() => {
    const orbit = new OrbitControls(camera, gl.domElement);
    orbit.maxPolarAngle = Math.PI / 2 - 0.08;
    orbit.minPolarAngle = 0.12;
    orbit.enableZoom = false;
    orbit.addEventListener("change", () => invalidate());
    controls.current = orbit;
    return () => {
      orbit.dispose();
      controls.current = null;
    };
  }, [camera, gl, invalidate]);

  useLayoutEffect(() => {
    camera.position.set(centerX + span * 0.83, ceiling + span * 0.64, centerZ + span * 0.88);
    controls.current?.target.set(centerX, ceiling * 0.28, centerZ);
    controls.current?.update();
    invalidate();
  }, [camera, cameraReset, ceiling, centerX, centerZ, invalidate, span]);

  useLayoutEffect(() => {
    if (!(camera instanceof OrthographicCamera) || !size.height || !size.width) return;
    const aspect = size.width / size.height;
    const halfHeight = Math.max(span * 0.44, span * 0.52 / aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, invalidate, size.height, size.width, span, zoom]);

  useEffect(() => {
    function cancel(event: KeyboardEvent) {
      if (event.key === "Escape" && drag.current) finishDrag();
    }
    const loseFocus = () => { if (drag.current) finishDrag(); };
    window.addEventListener("keydown", cancel);
    window.addEventListener("blur", loseFocus);
    return () => {
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("blur", loseFocus);
    };
  }, []);

  function finishDrag(commit = false) {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    if (controls.current) controls.current.enabled = true;
    setPreview(null);
    setPlacementError("");
    if (commit && (active.preview.x !== active.item.x || active.preview.y !== active.item.y)) placeItem(active.preview);
  }

  function startDrag(event: Pointer, item: Furniture) {
    if (event.button !== 0 || drag.current || !event.ray.intersectPlane(floorPlane, hit)) return;
    event.stopPropagation();
    (event.target as Element).setPointerCapture(event.pointerId);
    selectItem(item.id);
    drag.current = {item, preview: item, start: [hit.x * 100, hit.z * 100], pointer: event.pointerId};
    if (controls.current) controls.current.enabled = false;
  }

  function moveDrag(event: Pointer, itemId: string) {
    const active = drag.current;
    if (!active || active.item.id !== itemId || active.pointer !== event.pointerId || !event.ray.intersectPlane(floorPlane, hit)) return;
    event.stopPropagation();
    const [startX, startY] = active.start;
    const x = hit.x * 100 - startX, y = hit.z * 100 - startY;
    if (Math.hypot(x, y) < 2 && active.preview === active.item) return;
    const candidate = {...active.item, x: snap(active.item.x + x), y: snap(active.item.y + y)};
    if (candidate.x === active.preview.x && candidate.y === active.preview.y) return;
    active.preview = candidate;
    setPlacementError(furniturePlacementProblem(project, candidate));
    setPreview(candidate);
  }

  const flagged = new Set(checks.issues.filter(issue => issue.kind === "wall" || issue.kind === "collision").flatMap(issue => issue.itemIds));

  return (
    <>
      <color attach="background" args={["#edf1ee"]} />
      <hemisphereLight args={["#fbfdff", "#b3a28c", 2.15]} />
      <directionalLight position={[centerX - span, span * 1.4, centerZ + span / 2]} intensity={2} castShadow
        shadow-camera-left={-span} shadow-camera-right={span} shadow-camera-top={span} shadow-camera-bottom={-span}
        shadow-camera-near={0.1} shadow-camera-far={span * 4} shadow-bias={-0.0004} shadow-mapSize={[1024, 1024]} />
      {floor && <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <shapeGeometry args={[floor]} />
        <meshStandardMaterial color="#e5d6be" roughness={0.93} />
      </mesh>}
      {walls.map((wall, index) => <WallMesh key={index} wall={wall} />)}
      {project.layers.passages && checks.passages.map((passage, index) => (
        <mesh key={index} position={[(passage.x + passage.w / 2) / 100, 0.009, (passage.y + passage.d / 2) / 100]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[passage.w / 100, passage.d / 100]} />
          <meshBasicMaterial color={passage.warning ? "#ab6047" : "#7ba794"} transparent opacity={0.46} depthWrite={false} />
        </mesh>
      ))}
      {project.layers.marks && project.room.marks.filter(mark => mark.type !== "window" && mark.type !== "door").map(mark => (
        <mesh key={mark.id} position={[mark.x / 100, 0.018, mark.y / 100]}>
          <cylinderGeometry args={[0.042, 0.042, 0.018, 20]} />
          <meshBasicMaterial color={mark.type === "light" ? "#ce9a46" : "#53796e"} />
        </mesh>
      ))}
      {project.layers.furniture && project.items.map(item => (
        <FurnitureMesh key={item.id} item={preview?.id === item.id ? preview : item}
          selected={selection?.type === "item" && selection.id === item.id}
          invalid={preview?.id === item.id ? Boolean(placementError) : flagged.has(item.id)}
          handlers={{
            onPointerDown: event => startDrag(event, item),
            onPointerMove: event => moveDrag(event, item.id),
            onPointerUp: event => {
              if (drag.current?.item.id !== item.id || drag.current.pointer !== event.pointerId) return;
              event.stopPropagation();
              finishDrag(true);
              (event.target as Element).releasePointerCapture(event.pointerId);
            },
            onPointerCancel: () => finishDrag(),
            onLostPointerCapture: () => finishDrag(),
            onDoubleClick: event => { event.stopPropagation(); openItem(item.id); },
          }} />
      ))}
    </>
  );
}

class WebGLBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = {failed: false};

  static getDerivedStateFromError() {
    return {failed: true};
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export default function PlannerScene({ state }: { state: SceneState }) {
  const selected = state.selection?.type === "item" && state.project.layers.furniture
    ? state.project.items.find(item => item.id === state.selection?.id)
    : undefined;
  const fallback = <div className="scene-message"><p>Для 3D нужен WebGL 2.</p><button className="button secondary" onClick={state.showPlan}>Открыть 2D-план</button></div>;

  function rotate(item: Furniture) {
    const rect = footprint(item);
    const rotated = {...item, angle: (item.angle + 90) % 360};
    const next = footprint(rotated);
    state.placeItem({
      ...rotated,
      x: item.x + (rect.w - next.w) / 2,
      y: item.y + (rect.d - next.d) / 2,
    });
  }

  return (
    <div className="scene-3d" role="region" aria-label="Интерактивная 3D-сцена комнаты">
      <WebGLBoundary fallback={fallback}>
        <Canvas orthographic shadows frameloop="demand" dpr={[1, 1.75]} camera={sceneCamera}
          onPointerMissed={() => state.selectItem(null)} fallback={fallback}>
          <Scene state={state} />
        </Canvas>
      </WebGLBoundary>
      {selected ? (
        <div className="scene-toolbar">
          <span>{selected.name}</span>
          <button type="button" className="button secondary" onClick={() => rotate(selected)}>Повернуть 90°</button>
        </div>
      ) : <p className="scene-hint">Перетащите фон для обзора или предмет для перемещения.</p>}
    </div>
  );
}
