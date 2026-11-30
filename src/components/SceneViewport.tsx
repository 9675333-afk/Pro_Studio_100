import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ROOM_FEATURE_MAP, TEMPLATE_MAP } from '../data/catalog';
import { MATERIAL_MAP } from '../data/materials';
import {
  buildFurnitureGroup,
  buildRoomFeatureGroup,
  buildSelectionGizmo,
} from '../three/furnitureBuilder';
import {
  createPro100GridTexture,
  createSectionHatchTexture,
  disposeCachedTexturesAndMaterials,
  sectionShaderUniforms,
  sharedSectionClipPlanes,
} from '../three/proceduralTextures';
import {
  CameraViewMode,
  CustomDimension,
  GridStepMm,
  RenderMode,
  RoomConfig,
  RoomFeature,
  SceneModule,
  SectionConfig,
  SnapGuide,
} from '../types/furniture';
import { getRoomBounds, getRoomPolygon, getRoomWalls, snapToNearestWall } from '../utils/roomGeometry';
import { computeBoxPlaneIntersection, getEffectiveSectionPlane } from '../utils/sectionMath';
import { findAllCollidingIds, getModuleBounds, snapPosition } from '../utils/snapEngine';

const MM_TO_M = 0.001;
const M_TO_MM = 1000;

export interface SceneViewportHandle {
  captureScreenshot: (filename?: string) => void;
  resetCamera: () => void;
  getCardinalViewNormal: () => { x: number; y: number; z: number };
}

interface SceneViewportProps {
  room: RoomConfig;
  modules: SceneModule[];
  roomFeatures: RoomFeature[];
  customDimensions: CustomDimension[];
  selectedId: string | null;
  selectedType: 'module' | 'feature' | null;
  cameraMode: CameraViewMode;
  renderMode: RenderMode;
  gridStepMm: GridStepMm;
  magneticSnap: boolean;
  collisionDetection: boolean;
  blockCollisions: boolean;
  showGrid: boolean;
  showDimensions: boolean;
  verticalDragMode: boolean;
  dimensionToolActive: boolean;
  section: SectionConfig;
  onUpdateSection: (patch: Partial<SectionConfig>) => void;
  onSelectEntity: (id: string | null, type: 'module' | 'feature' | null) => void;
  onMoveModuleLive: (id: string, x: number, y: number, z: number) => void;
  onMoveFeatureLive: (id: string, x: number, y: number, z: number, rotationY?: number) => void;
  onCommitHistory: () => void;
  onDropTemplate: (templateId: string, x: number, y: number, z: number) => void;
  onDropFeature: (templateId: string, x: number, y: number, z: number, rotationY: number) => void;
  onDropMaterial: (
    materialId: string,
    targetModuleId: string,
    partRole: 'body' | 'front' | 'top' | 'hardware',
    shiftKey: boolean,
  ) => void;
  onAddCustomDimension: (
    p1: { x: number; y: number; z: number },
    p2: { x: number; y: number; z: number },
  ) => void;
}

interface DragState {
  entityType: 'module' | 'feature';
  entityId: string;
  plane: THREE.Plane;
  grabOffset: THREE.Vector3;
  vertical: boolean;
  startX: number;
  startY: number;
  startZ: number;
  lastValidX: number;
  lastValidY: number;
  lastValidZ: number;
  moved: boolean;
}

function makeTextSprite(text: string, bgColor = '#1e293b', textColor = '#ffffff'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 224;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(6, 10, 212, 44, 8);
  } else {
    ctx.rect(6, 10, 212, 44);
  }
  ctx.fill();
  ctx.fillStyle = textColor;
  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 112, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.36, 0.105, 1);
  sprite.renderOrder = 22;
  return sprite;
}

export const SceneViewport = forwardRef<SceneViewportHandle, SceneViewportProps>(
  function SceneViewport(props, ref) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);
    const [hoverState, setHoverState] = useState<'none' | 'grab' | 'crosshair'>('none');
    const [materialDropHint, setMaterialDropHint] = useState<string | null>(null);
    const [dimDraftInfo, setDimDraftInfo] = useState<{
      step: 1 | 2;
      distMm?: number;
    } | null>(null);

    const propsRef = useRef(props);
    propsRef.current = props;

    const engineRef = useRef<{
      scene: THREE.Scene;
      renderer: THREE.WebGLRenderer;
      perspCam: THREE.PerspectiveCamera;
      orthoCam: THREE.OrthographicCamera;
      activeCam: THREE.Camera;
      controls: OrbitControls;
      roomGroup: THREE.Group;
      modulesGroup: THREE.Group;
      featuresGroup: THREE.Group;
      gizmoGroup: THREE.Group;
      guidesGroup: THREE.Group;
      dimsGroup: THREE.Group;
      customDimsGroup: THREE.Group;
      sectionCapGroup: THREE.Group;
      sectionContoursGroup: THREE.Group;
      sectionHelperGroup: THREE.Group;
      ghostMesh: THREE.Mesh;
      dimCursorMesh: THREE.Mesh;
      dimStartPoint: { x: number; y: number; z: number } | null;
      moduleMeshes: Map<string, THREE.Group>;
      featureMeshes: Map<string, THREE.Group>;
      isSoftwareGl: boolean;
      maxAnisotropy: number;
      requestRender: () => void;
      applyCameraPreset: (mode: CameraViewMode, immediate?: boolean) => void;
      rebuildRoom: () => void;
      syncEntities: () => void;
      updateGizmoAndDims: () => void;
      updateCustomDims: (previewEnd?: { x: number; y: number; z: number } | null) => void;
      updateSnapGuides: (guides: SnapGuide[]) => void;
      updateSectionVisuals: () => void;
      dragState: DragState | null;
      camAnim: {
        active: boolean;
        targetPos: THREE.Vector3;
        targetLook: THREE.Vector3;
        targetOrthoZoom: number;
      };
    } | null>(null);

    useImperativeHandle(ref, () => ({
      captureScreenshot(filename = 'pro100_project_3d.png') {
        const eng = engineRef.current;
        if (!eng) return;
        const prevGizmoVis = eng.gizmoGroup.visible;
        const prevGuidesVis = eng.guidesGroup.visible;
        const prevHelperVis = eng.sectionHelperGroup.visible;
        eng.gizmoGroup.visible = false;
        eng.guidesGroup.visible = false;
        eng.sectionHelperGroup.visible = false;
        eng.dimCursorMesh.visible = false;
        eng.renderer.render(eng.scene, eng.activeCam);
        const dataUrl = eng.renderer.domElement.toDataURL('image/png');
        eng.gizmoGroup.visible = prevGizmoVis;
        eng.guidesGroup.visible = prevGuidesVis;
        eng.sectionHelperGroup.visible = prevHelperVis;
        eng.requestRender();

        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      },
      resetCamera() {
        const eng = engineRef.current;
        if (!eng) return;
        eng.applyCameraPreset(propsRef.current.cameraMode, false);
      },
      getCardinalViewNormal() {
        const eng = engineRef.current;
        if (!eng) return { x: 0, y: 0, z: -1 };
        const dir = new THREE.Vector3();
        eng.activeCam.getWorldDirection(dir);
        const ax = Math.abs(dir.x);
        const ay = Math.abs(dir.y);
        const az = Math.abs(dir.z);
        if (ay > ax * 1.4 && ay > az * 1.4) {
          return { x: 0, y: dir.y < 0 ? -1 : 1, z: 0 };
        }
        if (ax > az) {
          return { x: dir.x >= 0 ? 1 : -1, y: 0, z: 0 };
        }
        return { x: 0, y: 0, z: dir.z >= 0 ? 1 : -1 };
      },
    }));

    // Initialize WebGL Scene once
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = (() => {
        try {
          const probe = document.createElement('canvas').getContext('webgl2');
          if (!probe) return true;
          const ext = probe.getExtension('WEBGL_debug_renderer_info');
          const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
          const gpu = String(probe.getParameter(param));
          probe.getExtension('WEBGL_lose_context')?.loseContext();
          return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
        } catch {
          return true;
        }
      })();

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
        });
      } catch {
        setWebglError('Не удалось инициализировать WebGL 3D-сцену в текущем браузере.');
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.localClippingEnabled = true;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';

      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      renderer.setSize(width, height, false);
      container.appendChild(renderer.domElement);

      const maxAnisotropy = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#eef1f6');
      scene.fog = new THREE.Fog('#eef1f6', 16, 40);

      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
      roomEnv.dispose();
      pmremGenerator.dispose();

      const hemiLight = new THREE.HemisphereLight(0xf1f5ff, 0xded6cc, 0.72);
      hemiLight.position.set(2, 8, 2);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.35);
      keyLight.position.set(5.5, 6.5, 6.0);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 26;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.42);
      rimLight.position.set(-4, 4, -3);
      scene.add(rimLight);

      const aspect = width / Math.max(1, height);
      const perspCam = new THREE.PerspectiveCamera(42, aspect, 0.05, 60);
      const frustumHalfH = 2.4;
      const orthoCam = new THREE.OrthographicCamera(
        -frustumHalfH * aspect,
        frustumHalfH * aspect,
        frustumHalfH,
        -frustumHalfH,
        -30,
        50,
      );

      const controls = new OrbitControls(perspCam as THREE.Camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.09;
      controls.screenSpacePanning = true;
      controls.maxPolarAngle = Math.PI * 0.495;
      controls.minDistance = 0.8;
      controls.maxDistance = 20;

      const roomGroup = new THREE.Group();
      const modulesGroup = new THREE.Group();
      const featuresGroup = new THREE.Group();
      const gizmoGroup = new THREE.Group();
      const guidesGroup = new THREE.Group();
      const dimsGroup = new THREE.Group();
      const customDimsGroup = new THREE.Group();
      const sectionCapGroup = new THREE.Group();
      const sectionContoursGroup = new THREE.Group();
      const sectionHelperGroup = new THREE.Group();
      scene.add(
        roomGroup,
        modulesGroup,
        featuresGroup,
        sectionCapGroup,
        sectionContoursGroup,
        sectionHelperGroup,
        gizmoGroup,
        guidesGroup,
        dimsGroup,
        customDimsGroup,
      );

      const hatchTex = createSectionHatchTexture(maxAnisotropy);
      const hatchCapMat = new THREE.MeshBasicMaterial({
        map: hatchTex,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const hatchOutlineMat = new THREE.LineBasicMaterial({
        color: 0x0f172a,
      });
      const localContourMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uLocalCutShape: sectionShaderUniforms.uLocalCutShape,
          uLocalCutCenter: sectionShaderUniforms.uLocalCutCenter,
          uLocalCutRadius: sectionShaderUniforms.uLocalCutRadius,
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uLocalCutShape;
          uniform vec3 uLocalCutCenter;
          uniform float uLocalCutRadius;
          varying vec3 vWorldPos;
          void main() {
            vec3 d = vWorldPos - uLocalCutCenter;
            bool inside = false;
            if (uLocalCutShape < 0.5) {
              inside = length(d) <= uLocalCutRadius;
            } else if (uLocalCutShape < 1.5) {
              inside = max(max(abs(d.x), abs(d.y)), abs(d.z)) <= uLocalCutRadius;
            } else {
              inside = (length(d.xz) <= uLocalCutRadius) && (abs(d.y) <= uLocalCutRadius);
            }
            if (!inside) discard;
            gl_FragColor = vec4(0.18, 0.28, 0.45, 0.22);
          }
        `,
      });

      // Drag-from-catalog Ghost Mesh
      const ghostGeo = new THREE.BoxGeometry(1, 1, 1);
      const ghostMat = new THREE.MeshBasicMaterial({
        color: 0x2563eb,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const ghostMesh = new THREE.Mesh(ghostGeo, ghostMat);
      ghostMesh.visible = false;
      const ghostEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(ghostGeo),
        new THREE.LineBasicMaterial({ color: 0x1d4ed8 }),
      );
      ghostMesh.add(ghostEdges);
      scene.add(ghostMesh);

      // Dimension tool snap cursor sphere
      const dimCursorGeo = new THREE.SphereGeometry(0.032, 14, 14);
      const dimCursorMat = new THREE.MeshBasicMaterial({ color: 0xea580c, depthTest: false });
      const dimCursorMesh = new THREE.Mesh(dimCursorGeo, dimCursorMat);
      dimCursorMesh.visible = false;
      dimCursorMesh.renderOrder = 25;
      scene.add(dimCursorMesh);

      const moduleMeshes = new Map<string, THREE.Group>();
      const featureMeshes = new Map<string, THREE.Group>();

      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      const clock = new THREE.Clock();

      const camAnim = {
        active: false,
        targetPos: new THREE.Vector3(),
        targetLook: new THREE.Vector3(),
        targetOrthoZoom: 1,
      };

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || !gl.fenceSync) {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const requestRender = () => {
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          renderDirty = false;
          const eng = engineRef.current;
          if (!eng) {
            renderBusy = false;
            return;
          }

          const dt = Math.min(0.05, clock.getDelta() || 0.016);

          if (camAnim.active) {
            if (eng.isSoftwareGl) {
              eng.activeCam.position.copy(camAnim.targetPos);
              eng.controls.target.copy(camAnim.targetLook);
              if (eng.activeCam === eng.orthoCam) {
                eng.orthoCam.zoom = camAnim.targetOrthoZoom;
                eng.orthoCam.updateProjectionMatrix();
              }
              camAnim.active = false;
            } else {
              const alpha = 1 - Math.exp(-10 * dt);
              eng.activeCam.position.lerp(camAnim.targetPos, alpha);
              eng.controls.target.lerp(camAnim.targetLook, alpha);
              if (eng.activeCam === eng.orthoCam) {
                eng.orthoCam.zoom = THREE.MathUtils.lerp(
                  eng.orthoCam.zoom,
                  camAnim.targetOrthoZoom,
                  alpha,
                );
                eng.orthoCam.updateProjectionMatrix();
              }
              if (
                eng.activeCam.position.distanceTo(camAnim.targetPos) < 0.01 &&
                eng.controls.target.distanceTo(camAnim.targetLook) < 0.01
              ) {
                eng.activeCam.position.copy(camAnim.targetPos);
                eng.controls.target.copy(camAnim.targetLook);
                camAnim.active = false;
              } else {
                renderDirty = true;
              }
            }
          }

          eng.controls.update();
          renderer.render(scene, eng.activeCam);

          const done = () => {
            renderBusy = false;
            if (renderDirty) requestRender();
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      };

      controls.addEventListener('change', requestRender);
      controls.addEventListener('start', () => {
        camAnim.active = false;
      });

      const disposeGroupChildren = (grp: THREE.Group) => {
        while (grp.children.length > 0) {
          const child = grp.children[0];
          grp.remove(child);
          child.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
              (obj as THREE.Mesh).geometry?.dispose();
            }
            if ((obj as THREE.Sprite).isSprite) {
              const sp = obj as THREE.Sprite;
              sp.material.map?.dispose();
              sp.material.dispose();
            }
          });
        }
      };

      const rebuildRoom = () => {
        const { room, showGrid } = propsRef.current;
        disposeGroupChildren(roomGroup);

        const poly = getRoomPolygon(room);
        const walls = getRoomWalls(room);
        const bounds = getRoomBounds(room);
        const rh = room.height * MM_TO_M;

        const floorTex = showGrid
          ? createPro100GridTexture('#faf7f2', '#edd5c5', '#dfa987', maxAnisotropy)
          : null;
        const wallTex = showGrid
          ? createPro100GridTexture('#fcfaf7', '#efdad0', '#e2b79c', maxAnisotropy)
          : null;

        // Polygonal Floor (Shape in XY -> rotateX(-PI/2) puts (x, -y) -> (x, 0, z))
        const shape = new THREE.Shape();
        poly.forEach((p, idx) => {
          const xm = p.x * MM_TO_M;
          const ym = -p.z * MM_TO_M;
          if (idx === 0) shape.moveTo(xm, ym);
          else shape.lineTo(xm, ym);
        });
        shape.closePath();

        const floorGeo = new THREE.ShapeGeometry(shape);
        // Scale planar UVs so 0.5m = 1 texture tile (matching 500mm PRO100 grid!)
        const posAttr = floorGeo.attributes.position;
        const uvAttr = floorGeo.attributes.uv;
        for (let i = 0; i < posAttr.count; i++) {
          const px = posAttr.getX(i);
          const py = posAttr.getY(i);
          uvAttr.setXY(i, px / 0.5, -py / 0.5);
        }
        uvAttr.needsUpdate = true;
        floorGeo.rotateX(-Math.PI / 2);

        const floorMat = floorTex
          ? new THREE.MeshStandardMaterial({
              map: floorTex,
              roughness: 0.92,
              metalness: 0.0,
              polygonOffset: true,
              polygonOffsetFactor: 1,
              polygonOffsetUnits: 1,
            })
          : new THREE.MeshStandardMaterial({ color: '#f6f3ee', roughness: 0.92, metalness: 0.0 });

        const floorMesh = new THREE.Mesh(floorGeo, floorMat);
        floorMesh.receiveShadow = true;
        roomGroup.add(floorMesh);

        // Build each wall segment (supports non-orthogonal & angled walls!)
        for (const w of walls) {
          const lenM = w.lengthMm * MM_TO_M;
          const midX = ((w.x1 + w.x2) * 0.5) * MM_TO_M;
          const midZ = ((w.z1 + w.z2) * 0.5) * MM_TO_M;

          const wallGeo = new THREE.PlaneGeometry(lenM, rh);
          let wallMat: THREE.MeshStandardMaterial;
          if (wallTex) {
            const wt = wallTex.clone();
            wt.needsUpdate = true;
            wt.repeat.set(lenM / 0.5, rh / 0.5);
            wallMat = new THREE.MeshStandardMaterial({
              map: wt,
              roughness: 0.92,
              metalness: 0.0,
              side: THREE.FrontSide,
              polygonOffset: true,
              polygonOffsetFactor: 1,
              polygonOffsetUnits: 1,
            });
          } else {
            wallMat = new THREE.MeshStandardMaterial({
              color: '#fbf9f6',
              roughness: 0.92,
              metalness: 0.0,
              side: THREE.FrontSide,
            });
          }

          const wallMesh = new THREE.Mesh(wallGeo, wallMat);
          wallMesh.position.set(midX, rh / 2, midZ);
          // Default PlaneGeometry normal is +Z; rotateY(atan2(nx, nz)) aligns normal with inward (nx, nz)
          wallMesh.rotation.y = Math.atan2(w.nx, w.nz);
          wallMesh.receiveShadow = true;
          roomGroup.add(wallMesh);

          // Crisp corner vertical line
          const cornerLineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(w.x1 * MM_TO_M, 0, w.z1 * MM_TO_M),
            new THREE.Vector3(w.x1 * MM_TO_M, rh, w.z1 * MM_TO_M),
            new THREE.Vector3(w.x1 * MM_TO_M, rh, w.z1 * MM_TO_M),
            new THREE.Vector3(w.x2 * MM_TO_M, rh, w.z2 * MM_TO_M),
          ]);
          roomGroup.add(
            new THREE.LineSegments(cornerLineGeo, new THREE.LineBasicMaterial({ color: 0xcbd5e1 })),
          );
        }

        // Fit directional shadow frustum to room bounds
        const rw = bounds.width * MM_TO_M;
        const rd = bounds.depth * MM_TO_M;
        const cx = ((bounds.minX + bounds.maxX) * 0.5) * MM_TO_M;
        const cz = ((bounds.minZ + bounds.maxZ) * 0.5) * MM_TO_M;
        const halfShadow = Math.max(3.5, Math.max(rw, rd) * 0.85);
        keyLight.shadow.camera.left = -halfShadow;
        keyLight.shadow.camera.right = halfShadow;
        keyLight.shadow.camera.top = halfShadow;
        keyLight.shadow.camera.bottom = -halfShadow;
        keyLight.shadow.camera.updateProjectionMatrix();
        keyLight.target.position.set(cx, 0.8, cz);
        keyLight.target.updateMatrixWorld();
        keyLight.position.set(cx + 3.4, rh + 3.8, cz + rd * 0.6 + 2.5);

        requestRender();
      };

      const syncEntities = () => {
        const { modules, roomFeatures, renderMode } = propsRef.current;

        // Modules
        const activeModIds = new Set(modules.map((m) => m.id));
        for (const [id, grp] of moduleMeshes.entries()) {
          if (!activeModIds.has(id)) {
            modulesGroup.remove(grp);
            grp.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
                (obj as THREE.Mesh).geometry?.dispose();
              }
            });
            moduleMeshes.delete(id);
          }
        }

        for (const mod of modules) {
          const sig = JSON.stringify([
            renderMode,
            mod.kind,
            mod.w,
            mod.h,
            mod.d,
            mod.thickness,
            mod.bodyMaterialId,
            mod.frontMaterialId,
            mod.topMaterialId,
            mod.doorCount,
            mod.drawerCount,
            mod.shelfCount,
            mod.hasCountertop,
            mod.hasPlinth,
            mod.hasRod,
            mod.hasSink,
            mod.hasOven,
            mod.y > 900,
          ]);

          let grp = moduleMeshes.get(mod.id);
          if (!grp || grp.userData.signature !== sig) {
            if (grp) {
              modulesGroup.remove(grp);
              grp.traverse((obj) => {
                if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
                  (obj as THREE.Mesh).geometry?.dispose();
                }
              });
            }
            grp = buildFurnitureGroup(mod, maxAnisotropy, renderMode);
            grp.userData.signature = sig;
            moduleMeshes.set(mod.id, grp);
            modulesGroup.add(grp);
          }

          grp.visible = mod.visible;
          grp.position.set(mod.x * MM_TO_M, mod.y * MM_TO_M, mod.z * MM_TO_M);
          grp.rotation.set(0, THREE.MathUtils.degToRad(mod.rotationY), 0);
        }

        // Room Features (Doors, Windows, Communications)
        const activeFeatIds = new Set(roomFeatures.map((f) => f.id));
        for (const [id, grp] of featureMeshes.entries()) {
          if (!activeFeatIds.has(id)) {
            featuresGroup.remove(grp);
            grp.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
                (obj as THREE.Mesh).geometry?.dispose();
              }
            });
            featureMeshes.delete(id);
          }
        }

        for (const feat of roomFeatures) {
          const sig = JSON.stringify([renderMode, feat.kind, feat.w, feat.h, feat.d]);
          let grp = featureMeshes.get(feat.id);
          if (!grp || grp.userData.signature !== sig) {
            if (grp) {
              featuresGroup.remove(grp);
              grp.traverse((obj) => {
                if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
                  (obj as THREE.Mesh).geometry?.dispose();
                }
              });
            }
            grp = buildRoomFeatureGroup(feat, renderMode);
            grp.userData.signature = sig;
            featureMeshes.set(feat.id, grp);
            featuresGroup.add(grp);
          }
          grp.visible = feat.visible;
          grp.position.set(feat.x * MM_TO_M, feat.y * MM_TO_M, feat.z * MM_TO_M);
          grp.rotation.set(0, THREE.MathUtils.degToRad(feat.rotationY), 0);
        }

        requestRender();
      };

      const updateGizmoAndDims = () => {
        const {
          modules,
          roomFeatures,
          selectedId,
          selectedType,
          collisionDetection,
          showDimensions,
        } = propsRef.current;
        disposeGroupChildren(gizmoGroup);
        disposeGroupChildren(dimsGroup);

        const collidingIds = collisionDetection ? findAllCollidingIds(modules) : new Set<string>();

        for (const cid of collidingIds) {
          if (selectedType === 'module' && cid === selectedId) continue;
          const m = modules.find((x) => x.id === cid);
          if (!m || !m.visible) continue;
          const warnGizmo = buildSelectionGizmo(m.w, m.h, m.d, true);
          warnGizmo.position.set(m.x * MM_TO_M, m.y * MM_TO_M, m.z * MM_TO_M);
          warnGizmo.rotation.set(0, THREE.MathUtils.degToRad(m.rotationY), 0);
          gizmoGroup.add(warnGizmo);
        }

        const selEntity =
          selectedType === 'feature'
            ? roomFeatures.find((f) => f.id === selectedId)
            : modules.find((m) => m.id === selectedId);

        if (selEntity && selEntity.visible) {
          const isColliding = selectedType === 'module' && collidingIds.has(selEntity.id);
          const accent = selectedType === 'feature' ? 0x059669 : undefined;
          const g = buildSelectionGizmo(selEntity.w, selEntity.h, selEntity.d, isColliding, accent);
          g.position.set(selEntity.x * MM_TO_M, selEntity.y * MM_TO_M, selEntity.z * MM_TO_M);
          g.rotation.set(0, THREE.MathUtils.degToRad(selEntity.rotationY), 0);
          gizmoGroup.add(g);

          if (showDimensions) {
            const dimGroup = new THREE.Group();
            dimGroup.position.set(
              selEntity.x * MM_TO_M,
              selEntity.y * MM_TO_M,
              selEntity.z * MM_TO_M,
            );
            dimGroup.rotation.set(0, THREE.MathUtils.degToRad(selEntity.rotationY), 0);

            const w = selEntity.w * MM_TO_M;
            const h = selEntity.h * MM_TO_M;
            const d = selEntity.d * MM_TO_M;
            const lineMat = new THREE.LineBasicMaterial({
              color: selectedType === 'feature' ? 0x059669 : 0x1d4ed8,
            });

            const wPts = [
              new THREE.Vector3(-w / 2, h + 0.08, d / 2),
              new THREE.Vector3(w / 2, h + 0.08, d / 2),
            ];
            dimGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(wPts), lineMat));
            const wSprite = makeTextSprite(
              `${selEntity.w} мм`,
              selectedType === 'feature' ? '#047857' : '#1d4ed8',
            );
            wSprite.position.set(0, h + 0.14, d / 2);
            dimGroup.add(wSprite);

            const hPts = [
              new THREE.Vector3(w / 2 + 0.08, 0, d / 2),
              new THREE.Vector3(w / 2 + 0.08, h, d / 2),
            ];
            dimGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(hPts), lineMat));
            const hSprite = makeTextSprite(
              `${selEntity.h} мм`,
              selectedType === 'feature' ? '#047857' : '#1d4ed8',
            );
            hSprite.position.set(w / 2 + 0.24, h / 2, d / 2);
            dimGroup.add(hSprite);

            const dPts = [
              new THREE.Vector3(w / 2 + 0.08, 0.02, -d / 2),
              new THREE.Vector3(w / 2 + 0.08, 0.02, d / 2),
            ];
            dimGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(dPts), lineMat));
            const dSprite = makeTextSprite(`${selEntity.d} мм`, '#0f172a');
            dSprite.position.set(w / 2 + 0.24, 0.07, 0);
            dimGroup.add(dSprite);

            dimsGroup.add(dimGroup);
          }
        }

        requestRender();
      };

      const updateCustomDims = (previewEnd: { x: number; y: number; z: number } | null = null) => {
        const { customDimensions } = propsRef.current;
        const eng = engineRef.current;
        disposeGroupChildren(customDimsGroup);

        const drawDim = (
          p1: { x: number; y: number; z: number },
          p2: { x: number; y: number; z: number },
          colorHex: number,
          badgeBg: string,
        ) => {
          const v1 = new THREE.Vector3(p1.x * MM_TO_M, p1.y * MM_TO_M + 0.015, p1.z * MM_TO_M);
          const v2 = new THREE.Vector3(p2.x * MM_TO_M, p2.y * MM_TO_M + 0.015, p2.z * MM_TO_M);
          const distMm = Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z));
          if (distMm < 2) return;

          const mat = new THREE.LineBasicMaterial({ color: colorHex, depthTest: false });
          const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([v1, v2]), mat);
          line.renderOrder = 19;
          customDimsGroup.add(line);

          // Endpoint ticks
          const tickGeo = new THREE.SphereGeometry(0.018, 10, 10);
          const tickMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
          const m1 = new THREE.Mesh(tickGeo, tickMat);
          m1.position.copy(v1);
          const m2 = new THREE.Mesh(tickGeo, tickMat);
          m2.position.copy(v2);
          m1.renderOrder = 20;
          m2.renderOrder = 20;
          customDimsGroup.add(m1, m2);

          const mid = new THREE.Vector3().addVectors(v1, v2).multiplyScalar(0.5);
          mid.y += 0.06;
          const sprite = makeTextSprite(`${distMm} мм`, badgeBg);
          sprite.position.copy(mid);
          customDimsGroup.add(sprite);
        };

        for (const d of customDimensions) {
          drawDim(d.p1, d.p2, 0xea580c, '#c2410c');
        }

        if (eng?.dimStartPoint && previewEnd) {
          drawDim(eng.dimStartPoint, previewEnd, 0x2563eb, '#1d4ed8');
        }

        requestRender();
      };

      const updateSnapGuides = (guides: SnapGuide[]) => {
        disposeGroupChildren(guidesGroup);
        if (guides.length === 0) {
          requestRender();
          return;
        }

        const guideMat = new THREE.LineBasicMaterial({
          color: 0xef4444,
          depthTest: false,
        });

        for (const g of guides) {
          const pts: THREE.Vector3[] = [];
          const val = g.valueMm * MM_TO_M;
          const a1 = g.minA * MM_TO_M;
          const a2 = g.maxA * MM_TO_M;
          const b = g.constB * MM_TO_M;

          if (g.axis === 'x') {
            pts.push(new THREE.Vector3(val, b, a1), new THREE.Vector3(val, b, a2));
            pts.push(new THREE.Vector3(val, 0.01, a1), new THREE.Vector3(val, 2.5, a1));
          } else if (g.axis === 'z') {
            pts.push(new THREE.Vector3(a1, b, val), new THREE.Vector3(a2, b, val));
            pts.push(new THREE.Vector3(a1, 0.01, val), new THREE.Vector3(a1, 2.5, val));
          } else {
            pts.push(new THREE.Vector3(a1, val, b), new THREE.Vector3(a2, val, b));
          }

          const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), guideMat);
          line.renderOrder = 15;
          guidesGroup.add(line);
        }

        requestRender();
      };

      const LOCAL_BOX_CORNERS: ReadonlyArray<readonly [number, number, number]> = [
        [-1, -1, -1],
        [1, -1, -1],
        [1, 1, -1],
        [-1, 1, -1],
        [-1, -1, 1],
        [1, -1, 1],
        [1, 1, 1],
        [-1, 1, 1],
      ];
      const LOCAL_BOX_EDGES: ReadonlyArray<readonly [number, number]> = [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [4, 5],
        [5, 6],
        [6, 7],
        [7, 4],
        [0, 4],
        [1, 5],
        [2, 6],
        [3, 7],
      ];

      const updateSectionVisuals = () => {
        const { section, renderMode } = propsRef.current;
        disposeGroupChildren(sectionCapGroup);
        disposeGroupChildren(sectionContoursGroup);
        disposeGroupChildren(sectionHelperGroup);

        if (!section.enabled) {
          sharedSectionClipPlanes[0].set(new THREE.Vector3(0, 1, 0), 1e6);
          sectionShaderUniforms.uLocalCutEnabled.value = 0;
          requestRender();
          return;
        }

        const noopRay = () => {};

        if (section.mode === 'plane') {
          sectionShaderUniforms.uLocalCutEnabled.value = 0;
          const eff = getEffectiveSectionPlane(section);
          const normal = new THREE.Vector3(eff.nx, eff.ny, eff.nz).normalize();
          const pointM = new THREE.Vector3(eff.px * MM_TO_M, eff.py * MM_TO_M, eff.pz * MM_TO_M);
          sharedSectionClipPlanes[0].setFromNormalAndCoplanarPoint(normal, pointM);

          // Orthonormal basis on the cut plane for 45-degree hatch UV alignment
          const refAxis =
            Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
          const tangentT = new THREE.Vector3().crossVectors(normal, refAxis).normalize();
          const tangentB = new THREE.Vector3().crossVectors(normal, tangentT).normalize();
          const capOffset = normal.clone().multiplyScalar(0.0007);

          const intersectMeshBox = (mesh: THREE.Mesh) => {
            const dims = mesh.userData.boxDimsMm as { w: number; h: number; d: number } | undefined;
            if (!dims) return;
            const hx = dims.w * 0.5 * MM_TO_M;
            const hy = dims.h * 0.5 * MM_TO_M;
            const hz = dims.d * 0.5 * MM_TO_M;

            const corners: THREE.Vector3[] = [];
            const dists: number[] = [];
            for (const [sx, sy, sz] of LOCAL_BOX_CORNERS) {
              const wp = new THREE.Vector3(sx * hx, sy * hy, sz * hz).applyMatrix4(mesh.matrixWorld);
              corners.push(wp);
              dists.push(wp.clone().sub(pointM).dot(normal));
            }

            const hits: THREE.Vector3[] = [];
            const pushUnique = (pt: THREE.Vector3) => {
              for (const existing of hits) {
                if (existing.distanceToSquared(pt) < 1e-6) return;
              }
              hits.push(pt);
            };

            for (const [ia, ib] of LOCAL_BOX_EDGES) {
              const da = dists[ia];
              const db = dists[ib];
              const ca = corners[ia];
              const cb = corners[ib];
              if (Math.abs(da) < 1e-4) pushUnique(ca.clone());
              if (Math.abs(db) < 1e-4) pushUnique(cb.clone());
              if ((da > 1e-4 && db < -1e-4) || (da < -1e-4 && db > 1e-4)) {
                const t = da / (da - db);
                pushUnique(new THREE.Vector3().lerpVectors(ca, cb, t));
              }
            }

            if (hits.length < 3) return;

            const centroid = new THREE.Vector3();
            for (const h of hits) centroid.add(h);
            centroid.divideScalar(hits.length);

            const sorted = hits
              .map((h) => {
                const rel = h.clone().sub(centroid);
                return {
                  h,
                  angle: Math.atan2(rel.dot(tangentB), rel.dot(tangentT)),
                };
              })
              .sort((a, b) => a.angle - b.angle)
              .map((item) => item.h.add(capOffset));

            if (renderMode !== 'wireframe') {
              const positions: number[] = [];
              const uvs: number[] = [];
              const uvScale = 4.2;
              for (let i = 1; i < sorted.length - 1; i++) {
                const tri = [sorted[0], sorted[i], sorted[i + 1]];
                for (const p of tri) {
                  positions.push(p.x, p.y, p.z);
                  uvs.push(p.dot(tangentT) * uvScale, p.dot(tangentB) * uvScale);
                }
              }
              const capGeo = new THREE.BufferGeometry();
              capGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
              capGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
              capGeo.computeVertexNormals();
              const capMesh = new THREE.Mesh(capGeo, hatchCapMat);
              capMesh.raycast = noopRay;
              capMesh.renderOrder = 5;
              sectionCapGroup.add(capMesh);
            }

            const loopGeo = new THREE.BufferGeometry().setFromPoints(sorted);
            const loop = new THREE.LineLoop(loopGeo, hatchOutlineMat);
            loop.raycast = noopRay;
            loop.renderOrder = 6;
            sectionCapGroup.add(loop);
          };

          const collectFromGroup = (parent: THREE.Group) => {
            parent.updateMatrixWorld(true);
            for (const grp of parent.children) {
              if (!grp.visible) continue;
              grp.traverse((obj) => {
                const m = obj as THREE.Mesh;
                if (m.isMesh && m.userData.boxDimsMm) {
                  intersectMeshBox(m);
                }
              });
            }
          };

          collectFromGroup(modulesGroup);
          collectFromGroup(featuresGroup);

          // Room-bounded translucent section plane guide
          const roomBounds = getRoomBounds(propsRef.current.room);
          const roomH = propsRef.current.room.height;
          const roomBox = {
            cx: (roomBounds.minX + roomBounds.maxX) * 0.5,
            cy: roomH * 0.5,
            cz: (roomBounds.minZ + roomBounds.maxZ) * 0.5,
            w: Math.max(200, roomBounds.width),
            h: Math.max(200, roomH),
            d: Math.max(200, roomBounds.depth),
            rotY: 0,
          };

          let roomPolyMm = computeBoxPlaneIntersection(roomBox, eff);
          if (roomPolyMm.length < 3) {
            // If plane offset pushes outside room box, intersect at clamped room depth and translate
            const cornersMm = [
              [roomBounds.minX, 0, roomBounds.minZ],
              [roomBounds.maxX, 0, roomBounds.minZ],
              [roomBounds.minX, roomH, roomBounds.minZ],
              [roomBounds.maxX, roomH, roomBounds.minZ],
              [roomBounds.minX, 0, roomBounds.maxZ],
              [roomBounds.maxX, 0, roomBounds.maxZ],
              [roomBounds.minX, roomH, roomBounds.maxZ],
              [roomBounds.maxX, roomH, roomBounds.maxZ],
            ];
            let dMin = Infinity;
            let dMax = -Infinity;
            for (const [cx, cy, cz] of cornersMm) {
              const proj = cx * eff.nx + cy * eff.ny + cz * eff.nz;
              if (proj < dMin) dMin = proj;
              if (proj > dMax) dMax = proj;
            }
            const dEff = eff.px * eff.nx + eff.py * eff.ny + eff.pz * eff.nz;
            const span = Math.max(2, dMax - dMin);
            const margin = Math.min(20, span * 0.05);
            const dClamped = Math.max(dMin + margin, Math.min(dMax - margin, dEff));
            const delta = dEff - dClamped;
            const clampedPlane = {
              ...eff,
              px: eff.px - eff.nx * delta,
              py: eff.py - eff.ny * delta,
              pz: eff.pz - eff.nz * delta,
            };
            const basePoly = computeBoxPlaneIntersection(roomBox, clampedPlane);
            roomPolyMm = basePoly.map((v) => ({
              x: v.x + eff.nx * delta,
              y: v.y + eff.ny * delta,
              z: v.z + eff.nz * delta,
            }));
          }

          if (roomPolyMm.length >= 3) {
            const polyM = roomPolyMm.map(
              (v) => new THREE.Vector3(v.x * MM_TO_M, v.y * MM_TO_M, v.z * MM_TO_M),
            );
            const triPositions: number[] = [];
            for (let i = 1; i < polyM.length - 1; i++) {
              triPositions.push(
                polyM[0].x,
                polyM[0].y,
                polyM[0].z,
                polyM[i].x,
                polyM[i].y,
                polyM[i].z,
                polyM[i + 1].x,
                polyM[i + 1].y,
                polyM[i + 1].z,
              );
            }
            const planeFillGeo = new THREE.BufferGeometry();
            planeFillGeo.setAttribute(
              'position',
              new THREE.Float32BufferAttribute(triPositions, 3),
            );
            const planeFillMat = new THREE.MeshBasicMaterial({
              color: 0x0284c7,
              transparent: true,
              opacity: 0.035,
              side: THREE.DoubleSide,
              depthWrite: false,
            });
            const planeFillMesh = new THREE.Mesh(planeFillGeo, planeFillMat);
            planeFillMesh.raycast = noopRay;
            planeFillMesh.renderOrder = 3;
            sectionHelperGroup.add(planeFillMesh);

            const planeBorderGeo = new THREE.BufferGeometry().setFromPoints(polyM);
            const planeBorder = new THREE.LineLoop(
              planeBorderGeo,
              new THREE.LineBasicMaterial({
                color: 0x0284c7,
                transparent: true,
                opacity: 0.34,
                depthWrite: false,
              }),
            );
            planeBorder.raycast = noopRay;
            planeBorder.renderOrder = 4;
            sectionHelperGroup.add(planeBorder);
          }
        } else {
          // Local cutaway mode (Sphere / Cube / Cylinder)
          sharedSectionClipPlanes[0].set(new THREE.Vector3(0, 1, 0), 1e6);
          const centerM = new THREE.Vector3(
            section.localCenter.x * MM_TO_M,
            section.localCenter.y * MM_TO_M,
            section.localCenter.z * MM_TO_M,
          );
          const radiusM = Math.max(0.05, section.localDiameterMm * 0.5 * MM_TO_M);
          sectionShaderUniforms.uLocalCutEnabled.value = 1;
          sectionShaderUniforms.uLocalCutShape.value =
            section.localShape === 'sphere' ? 0 : section.localShape === 'box' ? 1 : 2;
          sectionShaderUniforms.uLocalCutCenter.value.copy(centerM);
          sectionShaderUniforms.uLocalCutRadius.value = radiusM;

          // Subtle semi-transparent center marker
          const centerDot = new THREE.Mesh(
            new THREE.SphereGeometry(0.014, 12, 12),
            new THREE.MeshBasicMaterial({
              color: 0x0ea5e9,
              transparent: true,
              opacity: 0.45,
              depthWrite: false,
            }),
          );
          centerDot.position.copy(centerM);
          centerDot.raycast = noopRay;
          sectionHelperGroup.add(centerDot);

          const softLineMat = new THREE.LineBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: section.localShape === 'box' ? 0.2 : 0.16,
            depthWrite: false,
          });
          const softShellMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.028,
            depthWrite: false,
            side: THREE.FrontSide,
          });

          if (section.localShape === 'sphere') {
            const shellGeo = new THREE.SphereGeometry(radiusM, 24, 16);
            const shell = new THREE.Mesh(shellGeo, softShellMat);
            shell.position.copy(centerM);
            shell.raycast = noopRay;
            sectionHelperGroup.add(shell);

            const makeCirclePts = (plane: 'xy' | 'xz' | 'yz') => {
              const pts: THREE.Vector3[] = [];
              const segs = 48;
              for (let i = 0; i < segs; i++) {
                const a = (i / segs) * Math.PI * 2;
                const c = Math.cos(a) * radiusM;
                const s = Math.sin(a) * radiusM;
                if (plane === 'xy') pts.push(new THREE.Vector3(c, s, 0));
                else if (plane === 'xz') pts.push(new THREE.Vector3(c, 0, s));
                else pts.push(new THREE.Vector3(0, c, s));
              }
              return pts;
            };
            for (const p of ['xy', 'xz', 'yz'] as const) {
              const ring = new THREE.LineLoop(
                new THREE.BufferGeometry().setFromPoints(makeCirclePts(p)),
                softLineMat,
              );
              ring.position.copy(centerM);
              ring.raycast = noopRay;
              sectionHelperGroup.add(ring);
            }
          } else if (section.localShape === 'box') {
            const boxGeo = new THREE.BoxGeometry(radiusM * 2, radiusM * 2, radiusM * 2);
            const shell = new THREE.Mesh(boxGeo, softShellMat);
            shell.position.copy(centerM);
            shell.raycast = noopRay;
            sectionHelperGroup.add(shell);

            const edges = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), softLineMat);
            edges.position.copy(centerM);
            edges.raycast = noopRay;
            sectionHelperGroup.add(edges);
          } else {
            const cylGeo = new THREE.CylinderGeometry(radiusM, radiusM, radiusM * 2, 28);
            const shell = new THREE.Mesh(cylGeo, softShellMat);
            shell.position.copy(centerM);
            shell.raycast = noopRay;
            sectionHelperGroup.add(shell);

            const segs = 40;
            for (const yOff of [-radiusM, radiusM]) {
              const pts: THREE.Vector3[] = [];
              for (let i = 0; i < segs; i++) {
                const a = (i / segs) * Math.PI * 2;
                pts.push(new THREE.Vector3(Math.cos(a) * radiusM, yOff, Math.sin(a) * radiusM));
              }
              const ring = new THREE.LineLoop(
                new THREE.BufferGeometry().setFromPoints(pts),
                softLineMat,
              );
              ring.position.copy(centerM);
              ring.raycast = noopRay;
              sectionHelperGroup.add(ring);
            }
            const vertPts: THREE.Vector3[] = [];
            for (const [vx, vz] of [
              [radiusM, 0],
              [-radiusM, 0],
              [0, radiusM],
              [0, -radiusM],
            ]) {
              vertPts.push(new THREE.Vector3(vx, -radiusM, vz), new THREE.Vector3(vx, radiusM, vz));
            }
            const verts = new THREE.LineSegments(
              new THREE.BufferGeometry().setFromPoints(vertPts),
              softLineMat,
            );
            verts.position.copy(centerM);
            verts.raycast = noopRay;
            sectionHelperGroup.add(verts);
          }

          // Light wireframe contours remaining inside the cutaway volume
          if (section.showContours) {
            const tmpPos = new THREE.Vector3();
            const tmpQuat = new THREE.Quaternion();
            const tmpScale = new THREE.Vector3();
            const addContoursFrom = (parent: THREE.Group) => {
              parent.updateMatrixWorld(true);
              for (const grp of parent.children) {
                if (!grp.visible) continue;
                grp.traverse((obj) => {
                  const m = obj as THREE.Mesh;
                  if (!m.isMesh || !m.geometry) return;
                  const edgesGeo = new THREE.EdgesGeometry(m.geometry, 25);
                  const segs = new THREE.LineSegments(edgesGeo, localContourMat);
                  m.matrixWorld.decompose(tmpPos, tmpQuat, tmpScale);
                  segs.position.copy(tmpPos);
                  segs.quaternion.copy(tmpQuat);
                  segs.scale.copy(tmpScale);
                  segs.raycast = noopRay;
                  segs.renderOrder = 4;
                  sectionContoursGroup.add(segs);
                });
              }
            };
            addContoursFrom(modulesGroup);
            addContoursFrom(featuresGroup);
          }
        }

        requestRender();
      };

      const applyCameraPreset = (mode: CameraViewMode, immediate = false) => {
        const { room } = propsRef.current;
        const bounds = getRoomBounds(room);
        const cx = ((bounds.minX + bounds.maxX) * 0.5) * MM_TO_M;
        const cy = (room.height * MM_TO_M) * 0.42;
        const cz = ((bounds.minZ + bounds.maxZ) * 0.5) * MM_TO_M;
        const maxSpan = Math.max(bounds.width, bounds.depth, room.height) * MM_TO_M;

        const look = new THREE.Vector3(cx, cy, cz);
        const pos = new THREE.Vector3();
        let useOrtho = true;
        let orthoZoom = 1.0;
        const baseScale = Math.max(0.55, Math.min(1.4, 4.2 / Math.max(2.0, maxSpan)));

        switch (mode) {
          case 'perspective':
            useOrtho = false;
            pos.set(cx + maxSpan * 0.62, cy + maxSpan * 0.48, cz + maxSpan * 1.12);
            controls.enableRotate = true;
            controls.maxPolarAngle = Math.PI * 0.495;
            break;
          case 'axonometry':
            pos.set(cx + 6.5, cy + 5.2, cz + 6.5);
            orthoZoom = 0.88 * baseScale;
            controls.enableRotate = true;
            controls.maxPolarAngle = Math.PI * 0.495;
            break;
          case 'top':
            look.set(cx, 0, cz);
            pos.set(cx, 8.0, cz + 0.001);
            orthoZoom = 0.92 * baseScale;
            controls.enableRotate = false;
            break;
          case 'front':
            pos.set(cx, cy, cz + 8.0);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
          case 'back':
            pos.set(cx, cy, cz - 8.0);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
          case 'right':
            pos.set(cx + 8.0, cy, cz);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
          case 'left':
            pos.set(cx - 8.0, cy, cz);
            orthoZoom = 1.05 * baseScale;
            controls.enableRotate = false;
            break;
        }

        const eng = engineRef.current;
        if (!eng) return;

        const nextCam = useOrtho ? orthoCam : perspCam;
        if (eng.activeCam !== nextCam) {
          nextCam.position.copy(pos);
          eng.activeCam = nextCam;
          controls.object = nextCam;
        }

        if (immediate || isSoftwareGl) {
          eng.activeCam.position.copy(pos);
          controls.target.copy(look);
          if (useOrtho) {
            orthoCam.zoom = orthoZoom;
            orthoCam.updateProjectionMatrix();
          }
          camAnim.active = false;
          controls.update();
          requestRender();
        } else {
          camAnim.targetPos.copy(pos);
          camAnim.targetLook.copy(look);
          camAnim.targetOrthoZoom = orthoZoom;
          camAnim.active = true;
          requestRender();
        }
      };

      engineRef.current = {
        scene,
        renderer,
        perspCam,
        orthoCam,
        activeCam: perspCam,
        controls,
        roomGroup,
        modulesGroup,
        featuresGroup,
        gizmoGroup,
        guidesGroup,
        dimsGroup,
        customDimsGroup,
        sectionCapGroup,
        sectionContoursGroup,
        sectionHelperGroup,
        ghostMesh,
        dimCursorMesh,
        dimStartPoint: null,
        moduleMeshes,
        featureMeshes,
        isSoftwareGl,
        maxAnisotropy,
        requestRender,
        applyCameraPreset,
        rebuildRoom,
        syncEntities,
        updateGizmoAndDims,
        updateCustomDims,
        updateSnapGuides,
        updateSectionVisuals,
        dragState: null,
        camAnim,
      };

      rebuildRoom();
      syncEntities();
      updateGizmoAndDims();
      updateCustomDims(null);
      updateSectionVisuals();
      applyCameraPreset(propsRef.current.cameraMode, true);

      if (!isSoftwareGl) {
        renderer.compile(scene, perspCam);
      }

      // Precision Raycasting (Mesh-only, zero 1m LineSegments false-grabs!)
      const raycaster = new THREE.Raycaster();
      raycaster.params.Line.threshold = 0.008;
      const pointerNdc = new THREE.Vector2();
      const hitPoint = new THREE.Vector3();
      const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

      const updatePointerNdc = (clientX: number, clientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      };

      const findHitEntity = (clientX: number, clientY: number) => {
        const eng = engineRef.current;
        if (!eng) return null;
        updatePointerNdc(clientX, clientY);
        raycaster.setFromCamera(pointerNdc, eng.activeCam);

        const hits = raycaster
          .intersectObjects([...eng.modulesGroup.children, ...eng.featuresGroup.children], true)
          .filter((h) => (h.object as THREE.Mesh).isMesh);

        if (hits.length === 0) return null;

        const firstMesh = hits[0].object as THREE.Mesh;
        const partRole = (firstMesh.userData.partRole as 'body' | 'front' | 'top' | 'hardware') ?? 'front';

        let obj: THREE.Object3D | null = firstMesh;
        while (obj && !obj.userData.moduleId && !obj.userData.featureId) {
          obj = obj.parent;
        }
        if (!obj) return null;

        if (obj.userData.moduleId) {
          return {
            entityType: 'module' as const,
            entityId: obj.userData.moduleId as string,
            partRole,
            point: hits[0].point.clone(),
          };
        }
        if (obj.userData.featureId) {
          return {
            entityType: 'feature' as const,
            entityId: obj.userData.featureId as string,
            partRole,
            point: hits[0].point.clone(),
          };
        }
        return null;
      };

      // Snap 3D cursor for Dimension Tool to room corners & module bounding corners
      const computeSnappedDimPoint = (clientX: number, clientY: number) => {
        const eng = engineRef.current;
        if (!eng) return null;
        updatePointerNdc(clientX, clientY);
        raycaster.setFromCamera(pointerNdc, eng.activeCam);

        // First check mesh hits for 3D surface snapping, else intersect floor/view plane
        const hits = raycaster
          .intersectObjects(
            [...eng.modulesGroup.children, ...eng.featuresGroup.children, ...eng.roomGroup.children],
            true,
          )
          .filter((h) => (h.object as THREE.Mesh).isMesh);

        let rawPt = new THREE.Vector3();
        if (hits.length > 0) {
          rawPt.copy(hits[0].point);
        } else if (!raycaster.ray.intersectPlane(floorPlane, rawPt)) {
          return null;
        }

        let px = rawPt.x * M_TO_MM;
        let py = Math.max(0, rawPt.y * M_TO_MM);
        let pz = rawPt.z * M_TO_MM;

        // Collect candidate 3D snap vertices (room corners + module corners)
        const candidates: Array<{ x: number; y: number; z: number }> = [];
        const poly = getRoomPolygon(propsRef.current.room);
        for (const p of poly) {
          candidates.push({ x: p.x, y: 0, z: p.z });
          candidates.push({ x: p.x, y: propsRef.current.room.height, z: p.z });
        }
        for (const m of propsRef.current.modules) {
          if (!m.visible) continue;
          const b = getModuleBounds(m);
          for (const bx of [b.minX, b.maxX]) {
            for (const by of [b.minY, b.maxY]) {
              for (const bz of [b.minZ, b.maxZ]) {
                candidates.push({ x: bx, y: by, z: bz });
              }
            }
          }
        }

        let bestDist = 110; // 110mm vertex snap radius
        for (const c of candidates) {
          const d = Math.hypot(c.x - px, c.y - py, c.z - pz);
          if (d < bestDist) {
            bestDist = d;
            px = c.x;
            py = c.y;
            pz = c.z;
          }
        }

        const step = propsRef.current.gridStepMm || 10;
        if (bestDist >= 110) {
          px = Math.round(px / step) * step;
          py = Math.round(py / step) * step;
          pz = Math.round(pz / step) * step;
        }

        return { x: Math.round(px), y: Math.round(py), z: Math.round(pz) };
      };

      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return;
        const eng = engineRef.current;
        if (!eng) return;

        // Section Plane picking by clicking a module face OR room wall
        const sec = propsRef.current.section;
        if (
          sec.enabled &&
          sec.mode === 'plane' &&
          (sec.pickPlaneActive ||
            (e.shiftKey &&
              !propsRef.current.dimensionToolActive &&
              (propsRef.current.cameraMode === 'perspective' ||
                propsRef.current.cameraMode === 'axonometry')))
        ) {
          updatePointerNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(pointerNdc, eng.activeCam);
          const hits = raycaster
            .intersectObjects([...eng.modulesGroup.children, ...eng.roomGroup.children], true)
            .filter((h) => (h.object as THREE.Mesh).isMesh);
          const firstHit = hits[0];
          const hitFace = firstHit?.face;
          if (firstHit && hitFace) {
            const nMat = new THREE.Matrix3().getNormalMatrix(firstHit.object.matrixWorld);
            const wn = hitFace.normal.clone().applyMatrix3(nMat).normalize();
            if (Math.abs(wn.y) < 0.015) {
              wn.y = 0;
              wn.normalize();
            }
            const camDir = new THREE.Vector3();
            eng.activeCam.getWorldDirection(camDir);
            if (wn.dot(camDir) < 0) {
              wn.negate();
            }
            propsRef.current.onUpdateSection({
              planeNormal: {
                x: Number(wn.x.toFixed(4)),
                y: Number(wn.y.toFixed(4)),
                z: Number(wn.z.toFixed(4)),
              },
              planePoint: {
                x: Math.round(firstHit.point.x * M_TO_MM),
                y: Math.round(firstHit.point.y * M_TO_MM),
                z: Math.round(firstHit.point.z * M_TO_MM),
              },
              planeOffsetMm: 0,
              pickPlaneActive: false,
            });
            return;
          }
        }

        // Local Cutaway Center picking by clicking anywhere in 3D scene
        if (
          sec.enabled &&
          sec.mode === 'local' &&
          (sec.pickCenterActive || (e.shiftKey && !propsRef.current.dimensionToolActive))
        ) {
          updatePointerNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(pointerNdc, eng.activeCam);
          const hits = raycaster
            .intersectObjects(
              [...eng.modulesGroup.children, ...eng.featuresGroup.children, ...eng.roomGroup.children],
              true,
            )
            .filter((h) => (h.object as THREE.Mesh).isMesh);
          let pt: THREE.Vector3 | null = null;
          if (hits.length > 0) {
            pt = hits[0].point;
          } else {
            const fallback = new THREE.Vector3();
            if (raycaster.ray.intersectPlane(floorPlane, fallback)) pt = fallback;
          }
          if (pt) {
            propsRef.current.onUpdateSection({
              localCenter: {
                x: Math.round(pt.x * M_TO_MM),
                y: Math.round(Math.max(0, pt.y * M_TO_MM)),
                z: Math.round(pt.z * M_TO_MM),
              },
              pickCenterActive: false,
            });
            return;
          }
        }

        // Dimension Placement Mode
        if (propsRef.current.dimensionToolActive) {
          const pt = computeSnappedDimPoint(e.clientX, e.clientY);
          if (!pt) return;
          if (!eng.dimStartPoint) {
            eng.dimStartPoint = pt;
            setDimDraftInfo({ step: 2, distMm: 0 });
            eng.updateCustomDims(pt);
          } else {
            const dist = Math.hypot(
              pt.x - eng.dimStartPoint.x,
              pt.y - eng.dimStartPoint.y,
              pt.z - eng.dimStartPoint.z,
            );
            if (dist >= 10) {
              propsRef.current.onAddCustomDimension(eng.dimStartPoint, pt);
            }
            eng.dimStartPoint = null;
            setDimDraftInfo({ step: 1 });
            eng.updateCustomDims(null);
          }
          return;
        }

        const hit = findHitEntity(e.clientX, e.clientY);
        if (!hit) {
          if (propsRef.current.selectedId !== null) {
            propsRef.current.onSelectEntity(null, null);
          }
          return;
        }

        propsRef.current.onSelectEntity(hit.entityId, hit.entityType);

        const entity =
          hit.entityType === 'module'
            ? propsRef.current.modules.find((m) => m.id === hit.entityId)
            : propsRef.current.roomFeatures.find((f) => f.id === hit.entityId);
        if (!entity || entity.locked) return;

        const vertical = propsRef.current.verticalDragMode || e.ctrlKey || e.metaKey;
        const plane = new THREE.Plane();
        if (vertical) {
          const camDir = new THREE.Vector3();
          eng.activeCam.getWorldDirection(camDir);
          camDir.y = 0;
          if (camDir.lengthSq() < 0.001) camDir.set(0, 0, -1);
          camDir.normalize();
          plane.setFromNormalAndCoplanarPoint(camDir, hit.point);
        } else {
          plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), hit.point);
        }

        const entPos = new THREE.Vector3(
          entity.x * MM_TO_M,
          entity.y * MM_TO_M,
          entity.z * MM_TO_M,
        );
        const grabOffset = new THREE.Vector3().subVectors(hit.point, entPos);

        eng.dragState = {
          entityType: hit.entityType,
          entityId: entity.id,
          plane,
          grabOffset,
          vertical,
          startX: entity.x,
          startY: entity.y,
          startZ: entity.z,
          lastValidX: entity.x,
          lastValidY: entity.y,
          lastValidZ: entity.z,
          moved: false,
        };
        eng.controls.enabled = false;
        renderer.domElement.setPointerCapture(e.pointerId);
      };

      let lastHoverCheck = 0;
      const onPointerMove = (e: PointerEvent) => {
        const eng = engineRef.current;
        if (!eng) return;

        if (propsRef.current.dimensionToolActive) {
          const pt = computeSnappedDimPoint(e.clientX, e.clientY);
          if (pt) {
            eng.dimCursorMesh.visible = true;
            eng.dimCursorMesh.position.set(pt.x * MM_TO_M, pt.y * MM_TO_M, pt.z * MM_TO_M);
            if (eng.dimStartPoint) {
              const distMm = Math.round(
                Math.hypot(
                  pt.x - eng.dimStartPoint.x,
                  pt.y - eng.dimStartPoint.y,
                  pt.z - eng.dimStartPoint.z,
                ),
              );
              setDimDraftInfo({ step: 2, distMm });
              eng.updateCustomDims(pt);
            } else {
              eng.requestRender();
            }
          }
          setHoverState('crosshair');
          return;
        } else if (eng.dimCursorMesh.visible) {
          eng.dimCursorMesh.visible = false;
          eng.requestRender();
        }

        if (eng.dragState) {
          updatePointerNdc(e.clientX, e.clientY);
          raycaster.setFromCamera(pointerNdc, eng.activeCam);
          if (!raycaster.ray.intersectPlane(eng.dragState.plane, hitPoint)) return;

          const rawPos = hitPoint.sub(eng.dragState.grabOffset);

          if (eng.dragState.entityType === 'feature') {
            const feat = propsRef.current.roomFeatures.find((f) => f.id === eng.dragState!.entityId);
            if (!feat) return;
            const rawX = rawPos.x * M_TO_MM;
            const rawY = eng.dragState.vertical
              ? Math.max(0, Math.min(propsRef.current.room.height - feat.h, rawPos.y * M_TO_MM))
              : eng.dragState.startY;
            const rawZ = eng.dragState.vertical ? eng.dragState.startZ : rawPos.z * M_TO_MM;

            let nextX = Math.round(rawX);
            let nextZ = Math.round(rawZ);
            let nextRot = feat.rotationY;

            const step = propsRef.current.gridStepMm;
            if (step > 0) {
              nextX = Math.round(nextX / step) * step;
              nextZ = Math.round(nextZ / step) * step;
            }

            if (feat.wallSnap && !eng.dragState.vertical) {
              const wallSnap = snapToNearestWall(
                rawX,
                rawZ,
                feat.d,
                propsRef.current.room,
                420,
              );
              if (wallSnap) {
                nextX = wallSnap.x;
                nextZ = wallSnap.z;
                nextRot = wallSnap.rotationY;
              }
            }

            const finalY = Math.round(rawY);
            if (
              nextX !== feat.x ||
              finalY !== feat.y ||
              nextZ !== feat.z ||
              nextRot !== feat.rotationY
            ) {
              eng.dragState.moved = true;
              propsRef.current.onMoveFeatureLive(feat.id, nextX, finalY, nextZ, nextRot);
            }
            return;
          }

          // Dragging furniture module
          const mod = propsRef.current.modules.find((m) => m.id === eng.dragState!.entityId);
          if (!mod) return;

          const rawX = rawPos.x * M_TO_MM;
          const rawY = eng.dragState.vertical ? rawPos.y * M_TO_MM : eng.dragState.startY;
          const rawZ = eng.dragState.vertical ? eng.dragState.startZ : rawPos.z * M_TO_MM;

          const useMagnetic = propsRef.current.magneticSnap || e.altKey;
          const snapped = snapPosition(
            { ...mod, x: rawX, y: rawY, z: rawZ },
            propsRef.current.modules,
            propsRef.current.room,
            {
              gridStepMm: propsRef.current.gridStepMm,
              magneticSnap: useMagnetic,
              clampToRoom: true,
              snapVertical: eng.dragState.vertical,
            },
          );

          eng.updateSnapGuides(snapped.guides);

          let finalX = snapped.x;
          let finalY = snapped.y;
          let finalZ = snapped.z;

          if (propsRef.current.blockCollisions && !e.shiftKey) {
            const testList = propsRef.current.modules.map((m) =>
              m.id === mod.id ? { ...m, x: finalX, y: finalY, z: finalZ } : m,
            );
            const colliding = findAllCollidingIds(testList);
            if (colliding.has(mod.id)) {
              finalX = eng.dragState.lastValidX;
              finalY = eng.dragState.lastValidY;
              finalZ = eng.dragState.lastValidZ;
            } else {
              eng.dragState.lastValidX = finalX;
              eng.dragState.lastValidY = finalY;
              eng.dragState.lastValidZ = finalZ;
            }
          } else {
            eng.dragState.lastValidX = finalX;
            eng.dragState.lastValidY = finalY;
            eng.dragState.lastValidZ = finalZ;
          }

          if (finalX !== mod.x || finalY !== mod.y || finalZ !== mod.z) {
            eng.dragState.moved = true;
            propsRef.current.onMoveModuleLive(mod.id, finalX, finalY, finalZ);
          }
          return;
        }

        const now = performance.now();
        if (now - lastHoverCheck > 45) {
          lastHoverCheck = now;
          const hit = findHitEntity(e.clientX, e.clientY);
          setHoverState(hit ? 'grab' : 'none');
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        const eng = engineRef.current;
        if (!eng || !eng.dragState) return;
        const wasMoved = eng.dragState.moved;
        eng.dragState = null;
        eng.controls.enabled = true;
        eng.updateSnapGuides([]);
        if (renderer.domElement.hasPointerCapture(e.pointerId)) {
          renderer.domElement.releasePointerCapture(e.pointerId);
        }
        if (wasMoved) {
          propsRef.current.onCommitHistory();
        }
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerUp);

      const resizeObserver = new ResizeObserver(() => {
        const eng = engineRef.current;
        if (!eng || !container) return;
        const cw = container.clientWidth || 1;
        const ch = container.clientHeight || 1;
        const asp = cw / ch;
        eng.perspCam.aspect = asp;
        eng.perspCam.updateProjectionMatrix();

        eng.orthoCam.left = -frustumHalfH * asp;
        eng.orthoCam.right = frustumHalfH * asp;
        eng.orthoCam.top = frustumHalfH;
        eng.orthoCam.bottom = -frustumHalfH;
        eng.orthoCam.updateProjectionMatrix();

        eng.renderer.setSize(cw, ch, false);
        eng.requestRender();
      });
      resizeObserver.observe(container);

      const handleContextLost = (ev: Event) => {
        ev.preventDefault();
        setWebglError('Контекст 3D-рендеринга временно приостановлен. Перезагрузите страницу.');
      };
      const handleContextRestored = () => {
        setWebglError(null);
        requestRender();
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

      return () => {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointercancel', onPointerUp);
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
        controls.dispose();
        disposeGroupChildren(roomGroup);
        disposeGroupChildren(modulesGroup);
        disposeGroupChildren(featuresGroup);
        disposeGroupChildren(gizmoGroup);
        disposeGroupChildren(guidesGroup);
        disposeGroupChildren(dimsGroup);
        disposeGroupChildren(customDimsGroup);
        disposeGroupChildren(sectionCapGroup);
        disposeGroupChildren(sectionContoursGroup);
        disposeGroupChildren(sectionHelperGroup);
        hatchCapMat.dispose();
        hatchOutlineMat.dispose();
        localContourMat.dispose();
        ghostGeo.dispose();
        ghostMat.dispose();
        dimCursorGeo.dispose();
        dimCursorMat.dispose();
        disposeCachedTexturesAndMaterials();
        renderer.dispose();
        if (renderer.domElement.parentElement === container) {
          container.removeChild(renderer.domElement);
        }
        engineRef.current = null;
      };
    }, []);

    useEffect(() => {
      engineRef.current?.rebuildRoom();
    }, [props.room, props.showGrid]);

    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.syncEntities();
      eng.updateGizmoAndDims();
      eng.updateSectionVisuals();
    }, [
      props.modules,
      props.roomFeatures,
      props.selectedId,
      props.selectedType,
      props.collisionDetection,
      props.showDimensions,
      props.renderMode,
    ]);

    useEffect(() => {
      engineRef.current?.updateSectionVisuals();
    }, [props.section, props.room]);

    useEffect(() => {
      engineRef.current?.updateCustomDims(null);
    }, [props.customDimensions]);

    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      if (!props.dimensionToolActive) {
        eng.dimStartPoint = null;
        eng.dimCursorMesh.visible = false;
        setDimDraftInfo(null);
        setHoverState('none');
        eng.updateCustomDims(null);
      } else {
        setDimDraftInfo({ step: 1 });
        setHoverState('crosshair');
      }
    }, [props.dimensionToolActive]);

    useEffect(() => {
      engineRef.current?.applyCameraPreset(props.cameraMode, false);
    }, [props.cameraMode]);

    // Drag & Drop from Library Panel
    const raycasterDnd = useRef(new THREE.Raycaster());
    const ndcDnd = useRef(new THREE.Vector2());
    const planeDnd = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
    const hitDnd = useRef(new THREE.Vector3());

    const computeDropCoords = (clientX: number, clientY: number, templateId: string) => {
      const eng = engineRef.current;
      const tpl = TEMPLATE_MAP[templateId];
      if (!eng || !tpl) return null;

      const rect = eng.renderer.domElement.getBoundingClientRect();
      ndcDnd.current.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndcDnd.current.y = -((clientY - rect.top) / rect.height) * 2 + 1;

      planeDnd.current.set(new THREE.Vector3(0, 1, 0), -tpl.defaultY * MM_TO_M);
      raycasterDnd.current.setFromCamera(ndcDnd.current, eng.activeCam);

      if (!raycasterDnd.current.ray.intersectPlane(planeDnd.current, hitDnd.current)) {
        const bounds = getRoomBounds(props.room);
        return {
          x: Math.round((bounds.minX + bounds.maxX) / 2),
          y: tpl.defaultY,
          z: Math.round(bounds.minZ + tpl.defaultDims.d / 2),
          guides: [] as SnapGuide[],
          tpl,
        };
      }

      const rawX = hitDnd.current.x * M_TO_MM;
      const rawZ = hitDnd.current.z * M_TO_MM;
      const snapped = snapPosition(
        {
          id: '__ghost',
          x: rawX,
          y: tpl.defaultY,
          z: rawZ,
          w: tpl.defaultDims.w,
          h: tpl.defaultDims.h,
          d: tpl.defaultDims.d,
          rotationY: 0,
        },
        props.modules,
        props.room,
        {
          gridStepMm: props.gridStepMm,
          magneticSnap: props.magneticSnap,
          clampToRoom: true,
        },
      );

      return { ...snapped, tpl };
    };

    const computeFeatureDropCoords = (clientX: number, clientY: number, templateId: string) => {
      const eng = engineRef.current;
      const tpl = ROOM_FEATURE_MAP[templateId];
      if (!eng || !tpl) return null;

      const rect = eng.renderer.domElement.getBoundingClientRect();
      ndcDnd.current.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndcDnd.current.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      planeDnd.current.set(new THREE.Vector3(0, 1, 0), -tpl.defaultY * MM_TO_M);
      raycasterDnd.current.setFromCamera(ndcDnd.current, eng.activeCam);

      let rawX = props.room.width / 2;
      let rawZ = tpl.defaultDims.d / 2;
      if (raycasterDnd.current.ray.intersectPlane(planeDnd.current, hitDnd.current)) {
        rawX = hitDnd.current.x * M_TO_MM;
        rawZ = hitDnd.current.z * M_TO_MM;
      }

      let x = Math.round(rawX);
      let z = Math.round(rawZ);
      let rot = 0;

      if (tpl.wallSnap) {
        const wallSnap = snapToNearestWall(rawX, rawZ, tpl.defaultDims.d, props.room, 900);
        if (wallSnap) {
          x = wallSnap.x;
          z = wallSnap.z;
          rot = wallSnap.rotationY;
        }
      }
      return { x, y: tpl.defaultY, z, rotationY: rot, tpl };
    };

    const findMeshHitForMaterial = (clientX: number, clientY: number) => {
      const eng = engineRef.current;
      if (!eng) return null;
      const rect = eng.renderer.domElement.getBoundingClientRect();
      ndcDnd.current.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndcDnd.current.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycasterDnd.current.setFromCamera(ndcDnd.current, eng.activeCam);
      const hits = raycasterDnd.current
        .intersectObjects(eng.modulesGroup.children, true)
        .filter((h) => (h.object as THREE.Mesh).isMesh);
      if (hits.length === 0) return null;

      const mesh = hits[0].object as THREE.Mesh;
      const partRole = (mesh.userData.partRole as 'body' | 'front' | 'top' | 'hardware') ?? 'front';
      let obj: THREE.Object3D | null = mesh;
      while (obj && !obj.userData.moduleId) {
        obj = obj.parent;
      }
      if (!obj?.userData.moduleId) return null;
      return { moduleId: obj.userData.moduleId as string, partRole };
    };

    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
      const dragTpl = (window as unknown as { __pro100DragTpl?: string }).__pro100DragTpl;
      const dragFeat = (window as unknown as { __pro100DragFeat?: string }).__pro100DragFeat;
      const dragMat = (window as unknown as { __pro100DragMat?: string }).__pro100DragMat;

      const hasTpl = e.dataTransfer.types.includes('application/x-pro100-template') || Boolean(dragTpl);
      const hasFeat = e.dataTransfer.types.includes('application/x-pro100-feature') || Boolean(dragFeat);
      const hasMat = e.dataTransfer.types.includes('application/x-pro100-material') || Boolean(dragMat);
      if (!hasTpl && !hasFeat && !hasMat) return;

      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';

      const eng = engineRef.current;
      if (!eng) return;

      if (hasTpl && dragTpl) {
        const res = computeDropCoords(e.clientX, e.clientY, dragTpl);
        if (!res) return;
        eng.ghostMesh.visible = true;
        eng.ghostMesh.scale.set(
          res.tpl.defaultDims.w * MM_TO_M,
          res.tpl.defaultDims.h * MM_TO_M,
          res.tpl.defaultDims.d * MM_TO_M,
        );
        eng.ghostMesh.position.set(
          res.x * MM_TO_M,
          (res.y + res.tpl.defaultDims.h / 2) * MM_TO_M,
          res.z * MM_TO_M,
        );
        eng.ghostMesh.rotation.set(0, 0, 0);
        eng.updateSnapGuides(res.guides);
        eng.requestRender();
        return;
      }

      if (hasFeat && dragFeat) {
        const res = computeFeatureDropCoords(e.clientX, e.clientY, dragFeat);
        if (!res) return;
        eng.ghostMesh.visible = true;
        eng.ghostMesh.scale.set(
          res.tpl.defaultDims.w * MM_TO_M,
          res.tpl.defaultDims.h * MM_TO_M,
          res.tpl.defaultDims.d * MM_TO_M,
        );
        eng.ghostMesh.position.set(
          res.x * MM_TO_M,
          (res.y + res.tpl.defaultDims.h / 2) * MM_TO_M,
          res.z * MM_TO_M,
        );
        eng.ghostMesh.rotation.set(0, THREE.MathUtils.degToRad(res.rotationY), 0);
        eng.requestRender();
        return;
      }

      if (hasMat) {
        const hit = findMeshHitForMaterial(e.clientX, e.clientY);
        if (hit) {
          const mod = props.modules.find((m) => m.id === hit.moduleId);
          const roleLabel =
            hit.partRole === 'top'
              ? 'Столешница'
              : hit.partRole === 'body'
                ? 'Корпус'
                : 'Фасад';
          setMaterialDropHint(mod ? `${mod.name} → ${roleLabel}` : null);
        } else {
          setMaterialDropHint(null);
        }
      }
    };

    const handleDragLeave = () => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.ghostMesh.visible = false;
      eng.updateSnapGuides([]);
      setMaterialDropHint(null);
      eng.requestRender();
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const eng = engineRef.current;
      if (!eng) return;

      eng.ghostMesh.visible = false;
      eng.updateSnapGuides([]);
      setMaterialDropHint(null);

      const templateId =
        e.dataTransfer.getData('application/x-pro100-template') ||
        (window as unknown as { __pro100DragTpl?: string }).__pro100DragTpl;
      if (templateId && TEMPLATE_MAP[templateId]) {
        const res = computeDropCoords(e.clientX, e.clientY, templateId);
        if (res) {
          props.onDropTemplate(templateId, res.x, res.y, res.z);
        }
        (window as unknown as { __pro100DragTpl?: string }).__pro100DragTpl = undefined;
        eng.requestRender();
        return;
      }

      const featureId =
        e.dataTransfer.getData('application/x-pro100-feature') ||
        (window as unknown as { __pro100DragFeat?: string }).__pro100DragFeat;
      if (featureId && ROOM_FEATURE_MAP[featureId]) {
        const res = computeFeatureDropCoords(e.clientX, e.clientY, featureId);
        if (res) {
          props.onDropFeature(featureId, res.x, res.y, res.z, res.rotationY);
        }
        (window as unknown as { __pro100DragFeat?: string }).__pro100DragFeat = undefined;
        eng.requestRender();
        return;
      }

      const materialId =
        e.dataTransfer.getData('application/x-pro100-material') ||
        (window as unknown as { __pro100DragMat?: string }).__pro100DragMat;
      if (materialId && MATERIAL_MAP[materialId]) {
        const hit = findMeshHitForMaterial(e.clientX, e.clientY);
        if (hit) {
          props.onDropMaterial(materialId, hit.moduleId, hit.partRole, e.shiftKey);
        }
        (window as unknown as { __pro100DragMat?: string }).__pro100DragMat = undefined;
      }
      eng.requestRender();
    };

    return (
      <div
        className="absolute inset-0 overflow-hidden bg-[#eef1f6]"
        style={{
          cursor:
            hoverState === 'crosshair' ||
            (props.section.enabled &&
              ((props.section.mode === 'plane' && props.section.pickPlaneActive) ||
                (props.section.mode === 'local' && props.section.pickCenterActive)))
              ? 'crosshair'
              : hoverState === 'grab'
                ? 'grab'
                : 'default',
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div ref={mountRef} className="absolute inset-0" />

        {materialDropHint && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-blue-300 bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-md">
            Назначить текстуру: {materialDropHint}
          </div>
        )}

        {dimDraftInfo && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-orange-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 shadow-md">
            {dimDraftInfo.step === 1
              ? 'Инструмент «Размер»: кликните начальную точку на 2D/3D сцене'
              : `Кликните конечную точку · Длина: ${dimDraftInfo.distMm ?? 0} мм`}
          </div>
        )}

        {props.section.enabled && props.section.mode === 'plane' && props.section.pickPlaneActive && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-sky-400 bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-md">
            Кликните по стене или грани модуля, чтобы задать секущую плоскость (или Shift+клик)
          </div>
        )}

        {props.section.enabled && props.section.mode === 'local' && props.section.pickCenterActive && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-lg border border-sky-400 bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-md">
            Кликните в 3D-сцене, чтобы задать центр местного сечения (или Shift+клик)
          </div>
        )}

        {webglError && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-100 p-6">
            <div className="max-w-md rounded-xl border border-slate-300 bg-white p-6 text-center shadow-sm">
              <p className="text-base font-semibold text-slate-900">Ошибка 3D-рендеринга</p>
              <p className="mt-2 text-sm text-slate-600">{webglError}</p>
            </div>
          </div>
        )}
      </div>
    );
  },
);
