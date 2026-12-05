import * as THREE from 'three';
import {
  sectionShaderUniforms,
  sharedSectionClipPlanes,
  syncSectionMaterialsSide,
} from '../../three/proceduralTextures';
import { RenderMode, RoomConfig, SectionConfig } from '../../types/furniture';
import { getRoomBounds } from '../../utils/roomGeometry';
import {
  clipPolygonByHalfSpace,
  computeBoxPlaneIntersection,
  getEffectiveSectionPlane,
} from '../../utils/sectionMath';
import { disposeGroupChildren } from './roomSceneBuilder';
import { M_TO_MM, MM_TO_M } from './sceneViewportTypes';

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

export interface UpdateSectionVisualsContext {
  section: SectionConfig;
  renderMode: RenderMode;
  room: RoomConfig;
  scene: THREE.Scene;
  modulesGroup: THREE.Group;
  featuresGroup: THREE.Group;
  sectionCapGroup: THREE.Group;
  sectionContoursGroup: THREE.Group;
  sectionHelperGroup: THREE.Group;
  hatchCapMat: THREE.MeshBasicMaterial;
  hatchOutlineMat: THREE.LineBasicMaterial;
  localContourMat: THREE.ShaderMaterial;
  requestRender: () => void;
}

export function updateSectionVisuals3D(ctx: UpdateSectionVisualsContext): void {
  const {
    section,
    renderMode,
    room,
    scene,
    modulesGroup,
    featuresGroup,
    sectionCapGroup,
    sectionContoursGroup,
    sectionHelperGroup,
    hatchCapMat,
    hatchOutlineMat,
    localContourMat,
    requestRender,
  } = ctx;

  disposeGroupChildren(sectionCapGroup);
  disposeGroupChildren(sectionContoursGroup);
  disposeGroupChildren(sectionHelperGroup);

  if (!section.enabled) {
    sharedSectionClipPlanes[0].set(new THREE.Vector3(0, 1, 0), 1e6);
    sectionShaderUniforms.uLocalCutEnabled.value = 0;
    sectionShaderUniforms.uSectionAnyEnabled.value = 0;
    syncSectionMaterialsSide(false, scene);
    requestRender();
    return;
  }

  sectionShaderUniforms.uSectionAnyEnabled.value = 1;
  syncSectionMaterialsSide(true, scene);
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
    const roomBounds = getRoomBounds(room);
    const roomH = room.height;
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

    // Cross-section hatching & crisp cut edges along the local cutaway boundary!
    const buildLocalCutHatchForMesh = (mesh: THREE.Mesh) => {
      const dims = mesh.userData.boxDimsMm as { w: number; h: number; d: number } | undefined;
      if (!dims) return;
      const hx = dims.w * 0.5 * MM_TO_M;
      const hy = dims.h * 0.5 * MM_TO_M;
      const hz = dims.d * 0.5 * MM_TO_M;
      const meshCenter = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
      const boxR = Math.hypot(hx, hy, hz);
      if (meshCenter.distanceTo(centerM) > boxR + radiusM + 0.02) return;

      if (section.localShape === 'box') {
        // 6 inward-facing cube faces
        const faces: Array<{ pt: THREE.Vector3; n: THREE.Vector3 }> = [
          { pt: new THREE.Vector3(centerM.x - radiusM, centerM.y, centerM.z), n: new THREE.Vector3(1, 0, 0) },
          { pt: new THREE.Vector3(centerM.x + radiusM, centerM.y, centerM.z), n: new THREE.Vector3(-1, 0, 0) },
          { pt: new THREE.Vector3(centerM.x, centerM.y - radiusM, centerM.z), n: new THREE.Vector3(0, 1, 0) },
          { pt: new THREE.Vector3(centerM.x, centerM.y + radiusM, centerM.z), n: new THREE.Vector3(0, -1, 0) },
          { pt: new THREE.Vector3(centerM.x, centerM.y, centerM.z - radiusM), n: new THREE.Vector3(0, 0, 1) },
          { pt: new THREE.Vector3(centerM.x, centerM.y, centerM.z + radiusM), n: new THREE.Vector3(0, 0, -1) },
        ];

        const corners: THREE.Vector3[] = [];
        for (const [sx, sy, sz] of LOCAL_BOX_CORNERS) {
          corners.push(new THREE.Vector3(sx * hx, sy * hy, sz * hz).applyMatrix4(mesh.matrixWorld));
        }

        for (let fi = 0; fi < faces.length; fi++) {
          const face = faces[fi];
          const dists = corners.map((c) => c.clone().sub(face.pt).dot(face.n));
          const hits: THREE.Vector3[] = [];
          const pushUnique = (pt: THREE.Vector3) => {
            for (const ex of hits) {
              if (ex.distanceToSquared(pt) < 1e-7) return;
            }
            hits.push(pt);
          };
          for (const [ia, ib] of LOCAL_BOX_EDGES) {
            const da = dists[ia];
            const db = dists[ib];
            if (Math.abs(da) < 1e-4) pushUnique(corners[ia].clone());
            if (Math.abs(db) < 1e-4) pushUnique(corners[ib].clone());
            if ((da > 1e-4 && db < -1e-4) || (da < -1e-4 && db > 1e-4)) {
              const t = da / (da - db);
              pushUnique(new THREE.Vector3().lerpVectors(corners[ia], corners[ib], t));
            }
          }
          if (hits.length < 3) continue;

          const refAx = Math.abs(face.n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
          const tanT = new THREE.Vector3().crossVectors(face.n, refAx).normalize();
          const tanB = new THREE.Vector3().crossVectors(face.n, tanT).normalize();
          const centroid = new THREE.Vector3();
          for (const h of hits) centroid.add(h);
          centroid.divideScalar(hits.length);

          let polyMm = hits
            .map((h) => {
              const rel = h.clone().sub(centroid);
              return { h, angle: Math.atan2(rel.dot(tanB), rel.dot(tanT)) };
            })
            .sort((a, b) => a.angle - b.angle)
            .map((item) => ({
              x: item.h.x * M_TO_MM,
              y: item.h.y * M_TO_MM,
              z: item.h.z * M_TO_MM,
            }));

          for (let oi = 0; oi < faces.length; oi++) {
            if (oi === fi) continue;
            const oface = faces[oi];
            polyMm = clipPolygonByHalfSpace(
              polyMm,
              { x: oface.pt.x * M_TO_MM, y: oface.pt.y * M_TO_MM, z: oface.pt.z * M_TO_MM },
              { x: oface.n.x, y: oface.n.y, z: oface.n.z },
            );
            if (polyMm.length < 3) break;
          }
          if (polyMm.length < 3) continue;

          const polyM = polyMm.map((v) =>
            new THREE.Vector3(v.x * MM_TO_M, v.y * MM_TO_M, v.z * MM_TO_M).addScaledVector(
              face.n,
              0.0007,
            ),
          );
          if (renderMode !== 'wireframe') {
            const positions: number[] = [];
            const uvs: number[] = [];
            for (let i = 1; i < polyM.length - 1; i++) {
              for (const p of [polyM[0], polyM[i], polyM[i + 1]]) {
                positions.push(p.x, p.y, p.z);
                uvs.push(p.dot(tanT) * 4.2, p.dot(tanB) * 4.2);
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
          const loop = new THREE.LineLoop(
            new THREE.BufferGeometry().setFromPoints(polyM),
            hatchOutlineMat,
          );
          loop.raycast = noopRay;
          loop.renderOrder = 6;
          sectionCapGroup.add(loop);
        }
      } else {
        // Sphere or Cylinder OBB-clipped 45-deg cross-section hatch surface
        const invMat = mesh.matrixWorld.clone().invert();
        const capShaderMat = new THREE.ShaderMaterial({
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
          uniforms: {
            uBoxInvMat: { value: invMat },
            uHalfExtents: { value: new THREE.Vector3(hx, hy, hz) },
            uWireframeOnly: { value: renderMode === 'wireframe' ? 1.0 : 0.0 },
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
            uniform mat4 uBoxInvMat;
            uniform vec3 uHalfExtents;
            uniform float uWireframeOnly;
            varying vec3 vWorldPos;
            void main() {
              vec3 localP = (uBoxInvMat * vec4(vWorldPos, 1.0)).xyz;
              vec3 d = uHalfExtents - abs(localP);
              float minD = min(min(d.x, d.y), d.z);
              if (minD < -0.0005) discard;
              float edge = step(minD, 0.0024);
              if (uWireframeOnly > 0.5) {
                if (edge < 0.5) discard;
                gl_FragColor = vec4(0.06, 0.09, 0.16, 1.0);
                return;
              }
              float diag = fract((vWorldPos.x + vWorldPos.y + vWorldPos.z) * 28.0);
              float hatch = step(diag, 0.22);
              vec3 col = mix(vec3(0.95, 0.96, 0.98), vec3(0.08, 0.14, 0.24), max(hatch, edge));
              gl_FragColor = vec4(col, 1.0);
            }
          `,
        });

        const addCapPart = (geo: THREE.BufferGeometry, pos: THREE.Vector3, rotX = 0) => {
          const cap = new THREE.Mesh(geo, capShaderMat);
          cap.position.copy(pos);
          if (rotX !== 0) cap.rotation.x = rotX;
          cap.raycast = noopRay;
          cap.renderOrder = 5;
          cap.userData.disposeMaterial = true;
          sectionCapGroup.add(cap);
        };

        if (section.localShape === 'sphere') {
          addCapPart(new THREE.SphereGeometry(radiusM, 28, 20), centerM);
        } else {
          addCapPart(new THREE.CylinderGeometry(radiusM, radiusM, radiusM * 2, 32, 1, true), centerM);
          addCapPart(
            new THREE.CircleGeometry(radiusM, 32),
            new THREE.Vector3(centerM.x, centerM.y + radiusM, centerM.z),
            -Math.PI / 2,
          );
          addCapPart(
            new THREE.CircleGeometry(radiusM, 32),
            new THREE.Vector3(centerM.x, centerM.y - radiusM, centerM.z),
            Math.PI / 2,
          );
        }
      }
    };

    const collectLocalCutFromGroup = (parent: THREE.Group) => {
      parent.updateMatrixWorld(true);
      for (const grp of parent.children) {
        if (!grp.visible) continue;
        grp.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.isMesh && m.userData.boxDimsMm) {
            buildLocalCutHatchForMesh(m);
          }
        });
      }
    };

    collectLocalCutFromGroup(modulesGroup);
    collectLocalCutFromGroup(featuresGroup);
  }

  requestRender();
}
