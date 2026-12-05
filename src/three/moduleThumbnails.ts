import * as THREE from 'three';
import { MODULE_TEMPLATES } from '../data/catalog';
import { FrontStyle, ModuleTemplate, SceneModule } from '../types/furniture';
import { getWebGLSupportState } from '../utils/webglSupport';
import { buildFurnitureGroup } from './furnitureBuilder';

function templateToPreviewModule(
  tpl: ModuleTemplate,
  frontStyleOverride?: FrontStyle,
  frontProfileIdOverride?: string,
): SceneModule {
  return {
    id: `preview_${tpl.id}`,
    templateId: tpl.id,
    name: tpl.name,
    kind: tpl.kind,
    x: 0,
    y: 0,
    z: 0,
    w: tpl.defaultDims.w,
    h: tpl.defaultDims.h,
    d: tpl.defaultDims.d,
    rotationY: 0,
    thickness: 16,
    frontStyle: frontStyleOverride ?? tpl.defaultFrontStyle ?? 'profile-classic',
    frontProfileId: frontProfileIdOverride ?? 'fiesta-classic',
    bodyMaterialId: tpl.defaultBodyMaterialId,
    frontMaterialId: tpl.defaultFrontMaterialId,
    topMaterialId: tpl.defaultTopMaterialId,
    doorCount: tpl.doorCount,
    drawerCount: tpl.drawerCount,
    shelfCount: tpl.shelfCount,
    hasCountertop: tpl.hasCountertop,
    hasPlinth: tpl.hasPlinth,
    hasRod: tpl.hasRod,
    hasSink: tpl.hasSink,
    hasOven: tpl.hasOven,
    visible: true,
    locked: false,
  };
}

let cachedModuleThumbnails: Record<string, string> | null = null;

/**
 * Generates 3D studio preview thumbnails for every furniture module template
 * in a single temporary offscreen WebGLRenderer pass.
 */
export function getModuleThumbnails(): Record<string, string> {
  if (cachedModuleThumbnails) return cachedModuleThumbnails;
  const result: Record<string, string> = {};

  const { supported } = getWebGLSupportState();
  if (!supported) {
    cachedModuleThumbnails = result;
    return result;
  }

  try {
    const w = 180;
    const h = 180;
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(w, h);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f1f5f9');

    const camera = new THREE.PerspectiveCamera(28, w / h, 0.05, 30);

    const amb = new THREE.AmbientLight(0xffffff, 0.82);
    scene.add(amb);

    const key = new THREE.DirectionalLight(0xfffaf0, 1.55);
    key.position.set(-2.2, 3.1, 2.4);
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xdbeafe, 0.65);
    fill.position.set(2.4, 1.0, 1.6);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0xffffff, 0.45);
    rim.position.set(0.5, 2.0, -2.5);
    scene.add(rim);

    const viewDir = new THREE.Vector3(0.68, 0.42, 1.0).normalize();
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();

    for (const tpl of MODULE_TEMPLATES) {
      const mod = templateToPreviewModule(tpl);
      const grp = buildFurnitureGroup(mod, 2, 'textured');
      scene.add(grp);

      box.setFromObject(grp);
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(size.x, size.y, size.z, 0.25);
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const dist = (maxDim * 0.68) / Math.tan(fovRad / 2) + maxDim * 0.35;

      camera.position.copy(center).addScaledVector(viewDir, dist);
      camera.lookAt(center);
      camera.updateProjectionMatrix();

      renderer.render(scene, camera);
      result[tpl.id] = renderer.domElement.toDataURL('image/png');

      scene.remove(grp);
      grp.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
          if (!obj.userData?.isSharedGeo) {
            (obj as THREE.Mesh).geometry?.dispose();
          }
        }
      });
    }

    renderer.dispose();
  } catch {
    // Fallback handled gracefully by SVG preview in caller
  }

  cachedModuleThumbnails = result;
  return result;
}
