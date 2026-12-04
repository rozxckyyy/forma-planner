import { Box3, LoadingManager, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { BufferGeometry, Material, Mesh, Object3D, Texture } from 'three';
import { validateGlb } from './furnitureAsset';

function disposeFurnitureScenes(scenes: Object3D[]) {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  const bitmaps = new Set<ImageBitmap>();
  for (const scene of scenes) scene.traverse(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    geometries.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (!(value as Texture | undefined)?.isTexture) continue;
        textures.add(value);
        if (typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap) bitmaps.add(value.image);
      }
    }
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
  textures.forEach(texture => texture.dispose());
  bitmaps.forEach(bitmap => bitmap.close());
}

export async function loadFurnitureModel(buffer: ArrayBuffer) {
  validateGlb(buffer);
  const manager = new LoadingManager();
  manager.setURLModifier(url => {
    if (!url.startsWith('blob:')) throw new Error('Внешние ресурсы GLB недоступны.');
    return url;
  });
  const { scene, scenes } = await new GLTFLoader(manager).parseAsync(buffer, '');

  const bounds = new Box3();
  scene?.updateMatrixWorld(true);
  scene?.traverseVisible(node => {
    const mesh = node as Mesh;
    if (!mesh.isMesh || !mesh.geometry.getAttribute('position')?.count) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    bounds.expandByObject(mesh, true);
  });
  const size = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  if (!scene || bounds.isEmpty() || !size.toArray().every(n => Number.isFinite(n) && n > 1e-8)) {
    disposeFurnitureScenes(scenes);
    throw new Error('У модели GLB должны быть ширина, глубина и высота.');
  }

  return { scene, size, offset: new Vector3(-center.x, -bounds.min.y, -center.z), dispose: () => disposeFurnitureScenes(scenes) };
}
