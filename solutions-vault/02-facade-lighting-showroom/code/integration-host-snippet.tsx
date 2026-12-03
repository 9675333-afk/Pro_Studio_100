// Контракт интеграции шоурума фрезеровок и освещения (FacadeShowroomModal)
// с хост-приложением (App.tsx, LeftSidebar.tsx, types/furniture.ts).

import React, { useState } from 'react';
import { FacadeShowroomModal } from '../components/FacadeShowroomModal';
import { FACADE_PROFILE_MAP } from '../data/facadeProfiles';
import { PriceConfig, SceneModule } from '../types/furniture';

// 1. Поля, необходимые в интерфейсе модуля мебели (SceneModule):
export interface FacadeHostModuleFields {
  id: string;
  name: string;
  w: number; // ширина, мм
  h: number; // высота, мм
  doorCount: number;
  drawerCount: number;
  frontStyle?: 'flat' | 'profile-classic';
  frontProfileId?: string; // 'fiesta-classic' | 'provence' | 'neo-classic' | 'modern-line'
  frontMaterialId: string;
}

// 2. Кнопка вызова шоурума в левой боковой панели (LeftSidebar.tsx):
export function ShowroomTriggerButton({ onOpenShowroom }: { onOpenShowroom: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpenShowroom}
      className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-100 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-200 transition-colors"
    >
      🛋 Открыть шоурум света
    </button>
  );
}

// 3. Состояние и подключение модалки в корневом компоненте (App.tsx):
export function HostShowroomIntegration({
  modules,
  selectedModule,
  priceConfig,
  onUpdateModule,
  onReplaceModules,
  notify,
}: {
  modules: SceneModule[];
  selectedModule: SceneModule | null;
  priceConfig: PriceConfig;
  onUpdateModule: (id: string, patch: Partial<SceneModule>, commitHistory?: boolean) => void;
  onReplaceModules: (next: SceneModule[]) => void;
  notify: (msg: string) => void;
}) {
  const [showroomModalOpen, setShowroomModalOpen] = useState(false);

  return (
    <>
      <ShowroomTriggerButton onOpenShowroom={() => setShowroomModalOpen(true)} />

      <FacadeShowroomModal
        open={showroomModalOpen}
        currentProfileId={selectedModule?.frontProfileId ?? 'fiesta-classic'}
        currentMaterialId={selectedModule?.frontMaterialId ?? 'mdf-fiesta-teal'}
        priceConfig={priceConfig}
        selectedModule={selectedModule}
        onSelectProfile={(profileId, materialId, applyToAll) => {
          const patch: Partial<SceneModule> = {
            frontStyle: 'profile-classic',
            frontProfileId: profileId,
            ...(materialId ? { frontMaterialId: materialId } : {}),
          };
          const profName = FACADE_PROFILE_MAP[profileId]?.shortName ?? profileId;

          if (!applyToAll && selectedModule) {
            if (selectedModule.doorCount === 0 && selectedModule.drawerCount === 0) {
              notify(`У модуля «${selectedModule.name}» нет фасадов`);
              return;
            }
            onUpdateModule(selectedModule.id, patch, true);
            notify(
              materialId
                ? `Геометрия «${profName}» и декор применены к «${selectedModule.name}»`
                : `Геометрия фасада «${profName}» применена к «${selectedModule.name}»`,
            );
          } else if (modules.length > 0) {
            const next = modules.map((m) =>
              m.doorCount > 0 || m.drawerCount > 0 ? { ...m, ...patch } : m,
            );
            onReplaceModules(next);
            notify(
              materialId
                ? `Геометрия «${profName}» и декор применены ко всем модулям`
                : `Геометрия фасада «${profName}» применена ко всем модулям с фасадами`,
            );
          }
        }}
        onClose={() => setShowroomModalOpen(false)}
      />
    </>
  );
}
