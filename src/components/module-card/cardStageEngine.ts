import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BoxBoundsMm, MM } from './moduleCardMath';

export interface CardStageEngine {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  amb: THREE.AmbientLight;
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  floorMesh: THREE.Mesh;
  grid: THREE.GridHelper;
  rootGroup: THREE.Group;
  neighborGhostGroup: THREE.Group;
  highlightGroup: THREE.Group;
  ghostGroup: THREE.Group;
  ghostFillMat: THREE.MeshBasicMaterial;
  ghostWireMat: THREE.LineBasicMaterial;
  neighborFillMat: THREE.MeshBasicMaterial;
  neighborEdgeMat: THREE.LineBasicMaterial;
  updateNeighborClipPlanes: (box: BoxBoundsMm) => void;
  envTex: THREE.Texture | null;
  lastEntityId: string | null;
  resetView: () => void;
  requestRender: () => void;
  renderNow: () => void;
}

let sharedCardStage: CardStageEngine | null = null;

export function disposeGroupChildren(group: THREE.Group, forceDisposeMaterial = false) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
        if (!obj.userData?.isSharedGeo) {
          (obj as THREE.Mesh).geometry?.dispose();
        }
        if ((forceDisposeMaterial || obj.userData?.disposeMaterial) && (obj as THREE.Mesh).material) {
          const mat = (obj as THREE.Mesh).material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat.dispose();
        }
      }
    });
  }
}

export function clearCardStageGroups(stage: CardStageEngine) {
  disposeGroupChildren(stage.rootGroup, false);
  disposeGroupChildren(stage.neighborGhostGroup, false);
  disposeGroupChildren(stage.highlightGroup, true);
}

export function invalidateCardStageEngine() {
  if (!sharedCardStage) return;
  try {
    clearCardStageGroups(sharedCardStage);
    sharedCardStage.controls.dispose();
    sharedCardStage.floorMesh.geometry.dispose();
    (sharedCardStage.floorMesh.material as THREE.Material).dispose();
    sharedCardStage.grid.geometry.dispose();
    if (Array.isArray(sharedCardStage.grid.material)) {
      sharedCardStage.grid.material.forEach((m) => m.dispose());
    } else {
      sharedCardStage.grid.material.dispose();
    }
    sharedCardStage.ghostGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
        (obj as THREE.Mesh).geometry?.dispose();
      }
    });
    sharedCardStage.ghostFillMat.dispose();
    sharedCardStage.ghostWireMat.dispose();
    sharedCardStage.neighborFillMat.dispose();
    sharedCardStage.neighborEdgeMat.dispose();
    sharedCardStage.envTex?.dispose();
    sharedCardStage.renderer.dispose();
  } catch {
    // Ignore disposal errors on lost context
  }
  sharedCardStage = null;
}

export function acquireCardStageEngine(isSoftwareGl: boolean): CardStageEngine | null {
  if (sharedCardStage) {
    try {
      const gl = sharedCardStage.renderer.getContext();
      if (!gl || gl.isContextLost()) {
        invalidateCardStageEngine();
      } else {
        return sharedCardStage;
      }
    } catch {
      invalidateCardStageEngine();
    }
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }

  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#eef2f6');

  const camera = new THREE.PerspectiveCamera(36, 520 / 440, 0.05, 30);
  camera.position.set(1.2, 1.0, 1.8);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.49;

  const amb = new THREE.AmbientLight(0xffffff, 0.52);
  scene.add(amb);

  const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.75);
  keyLight.position.set(-2.4, 3.2, 1.8);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -1.6;
  keyLight.shadow.camera.right = 1.6;
  keyLight.shadow.camera.top = 1.6;
  keyLight.shadow.camera.bottom = -1.6;
  keyLight.shadow.camera.near = 0.2;
  keyLight.shadow.camera.far = 12;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.45);
  fillLight.position.set(2.2, 1.2, -1.5);
  scene.add(fillLight);

  const floorGeo = new THREE.CircleGeometry(1.4, 48);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.ShadowMaterial({ opacity: 0.14 });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.receiveShadow = true;
  floorMesh.position.y = -0.002;
  scene.add(floorMesh);

  const grid = new THREE.GridHelper(2.4, 16, 0xcbd5e1, 0xe2e8f0);
  grid.position.y = -0.001;
  scene.add(grid);

  const rootGroup = new THREE.Group();
  scene.add(rootGroup);

  const neighborClipPlanes = [
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1),
    new THREE.Plane(new THREE.Vector3(1, 0, 0), 1),
    new THREE.Plane(new THREE.Vector3(0, -1, 0), 1),
    new THREE.Plane(new THREE.Vector3(0, 1, 0), 1),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), 1),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), 1),
  ];

  const updateNeighborClipPlanes = (box: BoxBoundsMm) => {
    const margin = 260;
    neighborClipPlanes[0].constant = (box.maxX + margin) * MM;
    neighborClipPlanes[1].constant = -(box.minX - margin) * MM;
    neighborClipPlanes[2].constant = (box.maxY + margin) * MM;
    neighborClipPlanes[3].constant = -(box.minY - margin) * MM;
    neighborClipPlanes[4].constant = (box.maxZ + margin) * MM;
    neighborClipPlanes[5].constant = -(box.minZ - margin) * MM;
  };

  const neighborFillMat = new THREE.MeshBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    clippingPlanes: neighborClipPlanes,
  });
  const neighborEdgeMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.35,
    clippingPlanes: neighborClipPlanes,
  });

  const neighborGhostGroup = new THREE.Group();
  scene.add(neighborGhostGroup);

  const highlightGroup = new THREE.Group();
  scene.add(highlightGroup);

  const ghostFillMat = new THREE.MeshBasicMaterial({
    color: 0x3b82f6,
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
  });
  const ghostWireMat = new THREE.LineBasicMaterial({
    color: 0x2563eb,
    transparent: true,
    opacity: 0.9,
  });
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const unitEdgeGeo = new THREE.EdgesGeometry(unitBoxGeo);
  const ghostFillMesh = new THREE.Mesh(unitBoxGeo, ghostFillMat);
  const ghostEdgeLine = new THREE.LineSegments(unitEdgeGeo, ghostWireMat);
  const ghostGroup = new THREE.Group();
  ghostGroup.add(ghostFillMesh, ghostEdgeLine);
  ghostGroup.visible = false;
  scene.add(ghostGroup);

  sharedCardStage = {
    renderer,
    scene,
    camera,
    controls,
    amb,
    keyLight,
    fillLight,
    floorMesh,
    grid,
    rootGroup,
    neighborGhostGroup,
    highlightGroup,
    ghostGroup,
    ghostFillMat,
    ghostWireMat,
    neighborFillMat,
    neighborEdgeMat,
    updateNeighborClipPlanes,
    envTex: null,
    lastEntityId: null,
    resetView: () => {},
    requestRender: () => {},
    renderNow: () => {},
  };

  return sharedCardStage;
}
