/**
 * Сниппет интеграции RightSidebar с хост-приложением (App.tsx) и 3D-сценой (SceneViewport.tsx).
 * Зафиксирован в неизменном виде из Pro_Studio_100.
 */

// ============================================================================
// 1. Подключение в App.tsx
// ============================================================================
/*
<RightSidebar
  selectedId={selectedId}
  selectedType={selectedType}
  selectedModuleName={selectedModule?.name}
  hasSelectedModuleWithFacades={Boolean(
    selectedModule && (selectedModule.doorCount > 0 || selectedModule.drawerCount > 0),
  )}
  priceConfig={priceConfig}
  onAddModule={(tplId) => addModuleFromTemplate(tplId)}
  onAddFeature={(tplId) => addFeatureFromTemplate(tplId)}
  onApplyMaterial={handleApplyMaterial}
  onApplyMilling={(profileId, applyToAll) => handleApplyMilling(profileId, applyToAll)}
/>
*/

// ============================================================================
// 2. Обработчики материалов и фрезеровки в App.tsx
// ============================================================================
/*
const handleApplyMaterial = useCallback(
  (materialId: string, slot: 'body' | 'front' | 'top', applyToAll: boolean) => {
    const key =
      slot === 'body' ? 'bodyMaterialId' : slot === 'front' ? 'frontMaterialId' : 'topMaterialId';
    if (applyToAll || !selectedModule) {
      if (!selectedModule && !applyToAll) {
        notify('Выделите модуль или зажмите Shift для замены во всем проекте');
        return;
      }
      const next = modules.map((m) => ({ ...m, [key]: materialId }));
      setModules(next);
      pushHistory(room, next);
      notify('Материал применен ко всем модулям проекта');
    } else {
      handleUpdateModule(selectedModule.id, { [key]: materialId }, true);
    }
  },
  [selectedModule, modules, room, pushHistory, handleUpdateModule, notify],
);

const handleDropMaterial = useCallback(
  (
    materialId: string,
    targetModuleId: string,
    partRole: 'body' | 'front' | 'top' | 'hardware',
    shiftKey: boolean,
  ) => {
    const mat = MATERIAL_MAP[materialId];
    if (!mat) return;
    const target = modules.find((m) => m.id === targetModuleId);
    if (!target) return;

    let slot: 'body' | 'front' | 'top' = 'front';
    if (partRole === 'top' && target.hasCountertop) {
      slot = 'top';
    } else if (partRole === 'body') {
      slot = 'body';
    } else if (mat.category === 'countertop' && target.hasCountertop) {
      slot = 'top';
    } else if (target.doorCount === 0 && target.drawerCount === 0) {
      slot = 'body';
    }

    const key =
      slot === 'body' ? 'bodyMaterialId' : slot === 'front' ? 'frontMaterialId' : 'topMaterialId';

    if (shiftKey) {
      const next = modules.map((m) => ({ ...m, [key]: materialId }));
      setModules(next);
      pushHistory(room, next);
    } else {
      handleUpdateModule(targetModuleId, { [key]: materialId }, true);
      setSelectedId(targetModuleId);
      setSelectedType('module');
    }
  },
  [modules, room, pushHistory, handleUpdateModule],
);

const handleApplyMilling = useCallback(
  (profileId: string, applyToAll: boolean, targetModuleId?: string) => {
    const targetMod = targetModuleId
      ? modules.find((m) => m.id === targetModuleId) ?? null
      : selectedModule;
    const isFlat = profileId === 'flat';
    const patch = isFlat
      ? { frontStyle: 'flat' as const }
      : { frontStyle: 'profile-classic' as const, frontProfileId: profileId };

    if (applyToAll) {
      if (modules.length === 0) return;
      const next = modules.map((m) =>
        m.doorCount > 0 || m.drawerCount > 0 ? { ...m, ...patch } : m,
      );
      setModules(next);
      pushHistory(room, next);
    } else if (targetMod) {
      if (targetMod.doorCount === 0 && targetMod.drawerCount === 0) return;
      handleUpdateModule(targetMod.id, patch, true);
      if (targetModuleId) {
        setSelectedId(targetMod.id);
        setSelectedType('module');
      }
    }
  },
  [modules, selectedModule, room, pushHistory, handleUpdateModule],
);
*/

// ============================================================================
// 3. Приёмник Drag-and-Drop на стороне 3D-сцены (SceneViewport.tsx)
// ============================================================================
/*
// Ключевой паттерн: в handleDragOver браузеры в sandboxed iframe запрещают чтение
// e.dataTransfer.getData(), поэтому ID перетаскиваемого объекта дублируется в:
//   window.__pro100DragTpl
//   window.__pro100DragFeat
//   window.__pro100DragMat
//   window.__pro100DragMilling
// А типы (MIME) в e.dataTransfer:
//   'application/x-pro100-template'
//   'application/x-pro100-feature'
//   'application/x-pro100-material'
//   'application/x-pro100-milling'

const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
  const dragTpl = (window as any).__pro100DragTpl;
  const dragFeat = (window as any).__pro100DragFeat;
  const dragMat = (window as any).__pro100DragMat;
  const dragMilling = (window as any).__pro100DragMilling;

  const hasTpl = e.dataTransfer.types.includes('application/x-pro100-template') || Boolean(dragTpl);
  const hasFeat = e.dataTransfer.types.includes('application/x-pro100-feature') || Boolean(dragFeat);
  const hasMat = e.dataTransfer.types.includes('application/x-pro100-material') || Boolean(dragMat);
  const hasMilling = e.dataTransfer.types.includes('application/x-pro100-milling') || Boolean(dragMilling);
  if (!hasTpl && !hasFeat && !hasMat && !hasMilling) return;

  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  // ... показ ghostMesh для tpl/feat или подсказки "Модуль → Роль детали" для mat/milling
};

const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
  e.preventDefault();
  // 1) Чтение templateId -> onDropTemplate(templateId, x, y, z)
  // 2) Чтение featureId  -> onDropFeature(featureId, x, y, z, rotationY)
  // 3) Чтение materialId -> Raycast mesh -> hit.partRole ('body'|'front'|'top') -> onDropMaterial(...)
  // 4) Чтение millingId  -> Raycast mesh -> onDropMilling(millingId, hit.moduleId, e.shiftKey)
  // 5) Очистка window.__pro100Drag*
};
*/
export {};
