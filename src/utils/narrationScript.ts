import { FACADE_PROFILE_MAP } from '../data/facadeProfiles';
import { MATERIAL_MAP } from '../data/materials';
import {
  CameraViewMode,
  DrawingDocType,
  ModuleEdgeConfig,
  RenderMode,
  RoomConfig,
  SceneModule,
} from '../types/furniture';
import { NarrationDetailStyle, RecordedCue, RecordedCueCategory } from '../types/recording';

export interface NarrationBuildResult {
  title: string;
  phrase: string;
  category: RecordedCueCategory;
}

const RENDER_MODE_RU: Record<RenderMode, string> = {
  wireframe: 'Каркас (линии)',
  sketch: 'Набросок с тенями',
  'hidden-line': 'Скрытие линий',
  color: 'Заливка цветом',
  'color-contours': 'Цвет с контурами',
  textured: 'Текстуры с линиями',
  translucent: 'Полупрозрачный режим',
  realistic: 'Фотореализм',
};

const CAMERA_MODE_RU: Record<CameraViewMode, string> = {
  perspective: '3D-перспектива',
  axonometry: 'Изометрия (аксонометрия)',
  top: '2D-план (вид сверху)',
  front: '2D-вид спереди',
  back: '2D-вид сзади',
  left: '2D-вид слева',
  right: '2D-вид справа',
};

const DOC_TYPE_RU: Record<DrawingDocType, string> = {
  agreement: 'Согласование с клиентом',
  assembly: 'Сборочные чертежи',
  specification: 'Спецификация материалов',
};

export function describeRoomIntro(room: RoomConfig, detail: NarrationDetailStyle): NarrationBuildResult {
  const roomName = room.name ? `«${room.name}»` : 'помещения';
  return {
    title: 'Старт записи сцены',
    category: 'room',
    phrase:
      detail === 'detailed'
        ? `Начинаем построение проекта ${roomName} размерами ${Math.round(room.width)} на ${Math.round(room.depth)} миллиметров и высотой потолка ${Math.round(room.height)} миллиметров.`
        : `Начинаем работу над проектом ${roomName}.`,
  };
}

export function describeModuleAdded(
  mod: SceneModule,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  const isUpper = mod.y >= 900;
  const zone = isUpper ? 'в верхний ярус' : 'в нижний ряд';
  return {
    title: `Добавлен модуль`,
    category: 'module',
    phrase:
      detail === 'detailed'
        ? `Устанавливаем ${zone} модуль «${mod.name}» габаритами ${Math.round(mod.w)} на ${Math.round(mod.h)} на ${Math.round(mod.d)} миллиметров.`
        : `Добавляем «${mod.name}» (${Math.round(mod.w)}×${Math.round(mod.h)} мм).`,
  };
}

export function describeFeatureAdded(
  name: string,
  w: number,
  h: number,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  return {
    title: `Элемент помещения`,
    category: 'room',
    phrase:
      detail === 'detailed'
        ? `Добавляем на стену элемент помещения «${name}» размером ${Math.round(w)} на ${Math.round(h)} миллиметров.`
        : `Размещаем «${name}».`,
  };
}

export function describeModuleMoved(
  mod: SceneModule,
  prev: SceneModule,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  const dx = Math.round(mod.x - prev.x);
  const dy = Math.round(mod.y - prev.y);
  const dz = Math.round(mod.z - prev.z);

  if (Math.abs(dy) >= 20 && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > Math.abs(dz)) {
    return {
      title: 'Смещение по высоте',
      category: 'move',
      phrase:
        detail === 'detailed'
          ? `Поднимаем или опускаем «${mod.name}» на отметку ${Math.round(mod.y)} миллиметров от пола.`
          : `Меняем высоту «${mod.name}» до ${Math.round(mod.y)} мм.`,
    };
  }
  return {
    title: 'Перемещение модуля',
    category: 'move',
    phrase:
      detail === 'detailed'
        ? `Передвигаем модуль «${mod.name}» вдоль композиции с точной привязкой к соседям.`
        : `Передвигаем «${mod.name}» на новое место.`,
  };
}

export function describeModulesSwapped(
  nameA: string,
  nameB: string,
  extraCount: number,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  return {
    title: 'Замена модулей местами',
    category: 'move',
    phrase:
      detail === 'detailed'
        ? `Меняем местами модули «${nameA}» и «${nameB}»${extraCount > 0 ? ' вместе с верхним ярусом' : ''}.`
        : `Меняем местами «${nameA}» и «${nameB}».`,
  };
}

export function describeModuleRotated(
  name: string,
  rotationY: number,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  return {
    title: 'Поворот модуля',
    category: 'move',
    phrase:
      detail === 'detailed'
        ? `Поворачиваем «${name}» под угол ${Math.round(rotationY)} градусов.`
        : `Поворачиваем «${name}».`,
  };
}

export function describeModuleUpdated(
  next: SceneModule,
  prev: SceneModule,
  detail: NarrationDetailStyle,
  coupledNeighbors = false,
): NarrationBuildResult | null {
  if (next.w !== prev.w || next.h !== prev.h || next.d !== prev.d) {
    return {
      title: 'Изменение габаритов',
      category: 'module',
      phrase:
        detail === 'detailed'
          ? `Изменяем размеры модуля «${next.name}» до ${Math.round(next.w)} на ${Math.round(next.h)} на ${Math.round(next.d)} миллиметров${coupledNeighbors ? ', соседние секции подстраиваются автоматически' : ''}.`
          : `Меняем размер «${next.name}» на ${Math.round(next.w)}×${Math.round(next.h)}×${Math.round(next.d)} мм.`,
    };
  }

  if (
    next.doorCount !== prev.doorCount ||
    next.drawerCount !== prev.drawerCount ||
    next.shelfCount !== prev.shelfCount
  ) {
    const parts: string[] = [];
    if (next.doorCount > 0) parts.push(`дверок: ${next.doorCount}`);
    if (next.drawerCount > 0) parts.push(`ящиков: ${next.drawerCount}`);
    if (next.shelfCount > 0) parts.push(`полок: ${next.shelfCount}`);
    const summary = parts.length > 0 ? parts.join(', ') : 'открытая ниша';
    return {
      title: 'Наполнение модуля',
      category: 'module',
      phrase:
        detail === 'detailed'
          ? `Настраиваем внутреннее наполнение «${next.name}»: ${summary}.`
          : `Обновляем наполнение «${next.name}» (${summary}).`,
    };
  }

  if (next.hasCountertop !== prev.hasCountertop) {
    return {
      title: 'Столешница',
      category: 'module',
      phrase: next.hasCountertop
        ? `Добавляем столешницу на модуль «${next.name}».`
        : `Убираем столешницу с модуля «${next.name}».`,
    };
  }
  if (next.hasSink !== prev.hasSink) {
    return {
      title: 'Мойка',
      category: 'module',
      phrase: next.hasSink
        ? `Врезаем мойку со смесителем в модуль «${next.name}».`
        : `Убираем мойку с модуля «${next.name}».`,
    };
  }
  if (next.hasOven !== prev.hasOven) {
    return {
      title: 'Варочная / духовка',
      category: 'module',
      phrase: next.hasOven
        ? `Устанавливаем бытовую технику в модуль «${next.name}».`
        : `Убираем встроенную технику из «${next.name}».`,
    };
  }
  if (next.hasBacklight !== prev.hasBacklight) {
    return {
      title: 'Подсветка LED',
      category: 'module',
      phrase: next.hasBacklight
        ? `Включаем светодиодную подсветку на модуле «${next.name}».`
        : `Отключаем подсветку на модуле «${next.name}».`,
    };
  }

  if (JSON.stringify(next.edgeConfig) !== JSON.stringify(prev.edgeConfig) && next.edgeConfig) {
    return describeEdgeConfig(next.edgeConfig, next.name, detail);
  }

  if (next.frontStyle !== prev.frontStyle || next.frontProfileId !== prev.frontProfileId) {
    const prof = next.frontStyle === 'flat' ? 'flat' : next.frontProfileId ?? 'fiesta-classic';
    return describeMillingApplied(prof, next.name, detail);
  }

  if (next.bodyMaterialId !== prev.bodyMaterialId) {
    return describeMaterialApplied(next.bodyMaterialId, 'body', next.name, detail);
  }
  if (next.frontMaterialId !== prev.frontMaterialId) {
    return describeMaterialApplied(next.frontMaterialId, 'front', next.name, detail);
  }
  if (next.topMaterialId !== prev.topMaterialId) {
    return describeMaterialApplied(next.topMaterialId, 'top', next.name, detail);
  }

  return null;
}

export function describeMaterialApplied(
  materialId: string,
  slot: 'body' | 'front' | 'top',
  scopeName: string | 'all',
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  const matName = MATERIAL_MAP[materialId]?.name ?? materialId;
  const slotPhrase =
    slot === 'front' ? 'на фасады' : slot === 'top' ? 'на столешницу' : 'на корпус';
  const scopePhrase = scopeName === 'all' ? 'всех модулей проекта' : `модуля «${scopeName}»`;
  return {
    title: 'Выбор материала',
    category: 'material',
    phrase:
      detail === 'detailed'
        ? `Назначаем материал «${matName}» ${slotPhrase} ${scopePhrase}.`
        : `Меняем материал ${slotPhrase} на «${matName}».`,
  };
}

export function describeMillingApplied(
  profileId: string,
  scopeName: string | 'all',
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  const label =
    profileId === 'flat'
      ? 'Гладкий фасад'
      : FACADE_PROFILE_MAP[profileId]?.name ?? 'Классическая фрезеровка';
  const scopePhrase = scopeName === 'all' ? 'для всех фасадов проекта' : `для модуля «${scopeName}»`;
  return {
    title: 'Фрезеровка фасада',
    category: 'material',
    phrase:
      detail === 'detailed'
        ? `Устанавливаем геометрию фасада «${label}» ${scopePhrase}.`
        : `Выбираем профиль «${label}».`,
  };
}

export function describeEdgeConfig(
  edgeConfig: ModuleEdgeConfig,
  scopeName: string | 'all',
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  const f = edgeConfig.frontEdgeMm ?? 2;
  const bv = edgeConfig.bodyVisibleEdgeMm ?? 1;
  const bh = edgeConfig.bodyHiddenEdgeMm ?? 0.5;
  const scope = scopeName === 'all' ? 'ко всем модулям' : `для «${scopeName}»`;
  return {
    title: 'Кромка и завал торцов',
    category: 'material',
    phrase:
      detail === 'detailed'
        ? `Настраиваем кромку ${scope}: фасады ${f} миллиметра, лицевой корпус ${bv} миллиметра, скрытые торцы ${bh} миллиметра.`
        : `Кромка ${scope}: ${f} / ${bv} / ${bh} мм.`,
  };
}

export function describeModuleDuplicated(
  name: string,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  return {
    title: 'Дублирование модуля',
    category: 'module',
    phrase:
      detail === 'detailed'
        ? `Дублируем «${name}» и устанавливаем копию вплотную рядом в ряду.`
        : `Копируем «${name}».`,
  };
}

export function describeModuleDeleted(
  name: string,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  return {
    title: 'Удаление объекта',
    category: 'module',
    phrase:
      detail === 'detailed'
        ? `Удаляем «${name}» из композиции сцены.`
        : `Удаляем «${name}».`,
  };
}

export function describeDimensionAdded(
  lengthMm: number,
  count = 1,
  is2d = false,
  detail: NarrationDetailStyle = 'detailed',
): NarrationBuildResult {
  const space = is2d ? 'на 2D-чертеже' : 'в 3D-сцене';
  if (count > 1) {
    return {
      title: 'Серия размеров',
      category: 'dimension',
      phrase:
        detail === 'detailed'
          ? `Автоматически проставляем цепочку из ${count} размеров ${space} для контроля габаритов.`
          : `Проставляем цепной размер (${count} шт.).`,
    };
  }
  return {
    title: 'Простановка размера',
    category: 'dimension',
    phrase:
      detail === 'detailed'
        ? `Фиксируем линейный размер ${Math.round(lengthMm)} миллиметров ${space}.`
        : `Размер ${Math.round(lengthMm)} мм.`,
  };
}

export function describeRenderModeChanged(
  mode: RenderMode,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  const label = RENDER_MODE_RU[mode] ?? mode;
  return {
    title: `Режим «${label}»`,
    category: 'camera',
    phrase:
      detail === 'detailed'
        ? `Переключаем визуализацию в режим «${label}» для оценки ${mode === 'realistic' ? 'материалов и света' : 'конструктива'}.`
        : `Переключаемся на «${label}».`,
  };
}

export function describeCameraModeChanged(
  mode: CameraViewMode,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  const label = CAMERA_MODE_RU[mode] ?? mode;
  return {
    title: label,
    category: 'camera',
    phrase:
      detail === 'detailed'
        ? `Переходим на камеру «${label}» для проверки расположения деталей.`
        : `Вид: ${label}.`,
  };
}

export function describeDrawingAction(
  kind: 'open' | 'doc-type' | 'callout' | 'close',
  docType?: DrawingDocType,
  detail: NarrationDetailStyle = 'detailed',
): NarrationBuildResult {
  if (kind === 'open') {
    const label = docType ? DOC_TYPE_RU[docType] : 'Чертежи ГОСТ';
    return {
      title: '2D-студия чертежей',
      category: 'drawing',
      phrase:
        detail === 'detailed'
          ? `Открываем студию 2D-чертежей в разделе «${label}» с автоматической спецификацией.`
          : `Открываем чертежи: ${label}.`,
    };
  }
  if (kind === 'doc-type' && docType) {
    const label = DOC_TYPE_RU[docType];
    return {
      title: label,
      category: 'drawing',
      phrase: `Переключаемся на комплект документов «${label}».`,
    };
  }
  if (kind === 'callout') {
    return {
      title: 'Выноска на чертеже',
      category: 'drawing',
      phrase: 'Добавляем выносную полку с позицией детали на сборочный лист.',
    };
  }
  return {
    title: 'Возврат в 3D-сцену',
    category: 'camera',
    phrase: 'Возвращаемся в 3D-сцену для продолжения моделирования.',
  };
}

export function describeSectionAction(
  kind: 'enable' | 'disable' | 'snapshot',
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  if (kind === 'snapshot') {
    return {
      title: 'Снимок сечения',
      category: 'section',
      phrase:
        detail === 'detailed'
          ? 'Сохраняем снимок разреза, чтобы вывести Узел А на сборочный чертёж.'
          : 'Сохраняем снимок сечения.',
    };
  }
  if (kind === 'enable') {
    return {
      title: 'Секущая плоскость',
      category: 'section',
      phrase:
        detail === 'detailed'
          ? 'Активируем разрез сцены для просмотра внутреннего наполнения и толщин панелей.'
          : 'Включаем разрез сцены.',
    };
  }
  return {
    title: 'Отключение разреза',
    category: 'section',
    phrase: 'Выключаем разрез и показываем мебель целиком.',
  };
}

export function describeTimelapseStep(
  mod: SceneModule,
  stepIndex: number,
  totalSteps: number,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  const matFront = MATERIAL_MAP[mod.frontMaterialId]?.name ?? '';
  const hasFaces = mod.doorCount > 0 || mod.drawerCount > 0;
  return {
    title: `Модуль №${stepIndex} из ${totalSteps}`,
    category: 'module',
    phrase:
      detail === 'detailed'
        ? `Собираем изделие №${stepIndex}: «${mod.name}» размером ${Math.round(mod.w)} на ${Math.round(mod.h)} миллиметров${hasFaces && matFront ? `, фасады «${matFront}»` : ''}.`
        : `Модуль №${stepIndex}: собираем «${mod.name}».`,
  };
}

export function describeAssemblySubstep(
  mod: SceneModule,
  stepIndex: number,
  totalSteps: number,
  phase: import('../types/recording').AssemblyVisualPhase,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  const modLabel = `Модуль ${stepIndex}/${totalSteps} · «${mod.name}»`;
  switch (phase) {
    case 'approach-carcass':
      return {
        title: `${modLabel} — Подача деталей`,
        category: 'module',
        phrase:
          detail === 'detailed'
            ? `Модуль №${stepIndex} «${mod.name}»: к центру комнаты подаются дно, боковины и крыша корпуса.`
            : `Изделие №${stepIndex} «${mod.name}»: подаём дно, боковины и крышу.`,
      };
    case 'lock-carcass':
      return {
        title: `${modLabel} — Сборка каркаса`,
        category: 'module',
        phrase: 'Детали сходятся в единый корпус с точной фиксацией.',
      };
    case 'screw-left':
      return {
        title: `${modLabel} — Евровинты слева`,
        category: 'module',
        phrase: 'Стягиваем корпус евровинтами с левой стороны.',
      };
    case 'screw-right':
      return {
        title: `${modLabel} — Евровинты справа`,
        category: 'module',
        phrase: 'Закручиваем евровинты с правой стороны корпуса.',
      };
    case 'back-panel':
      return {
        title: `${modLabel} — Задняя стенка ХДФ`,
        category: 'module',
        phrase:
          detail === 'detailed'
            ? 'Переходим назад, устанавливаем заднюю стенку ХДФ и фиксируем её гвоздиками по периметру.'
            : 'Фиксируем заднюю стенку ХДФ с обратной стороны.',
      };
    case 'interior':
      return {
        title: `${modLabel} — Внутреннее наполнение`,
        category: 'module',
        phrase:
          detail === 'detailed'
            ? 'Возвращаемся вперёд и каскадно устанавливаем внутреннее наполнение и полки по своим местам.'
            : 'Устанавливаем внутреннее наполнение и полки.',
      };
    case 'facades':
      return {
        title: `${modLabel} — Фасады и фурнитура`,
        category: 'module',
        phrase:
          detail === 'detailed'
            ? 'Навешиваем фасады с доводчиками, ручки и проверяем зазоры.'
            : 'Навешиваем фасады на корпус.',
      };
    case 'dock-module':
      return {
        title: `${modLabel} — Установка на место`,
        category: 'move',
        phrase: `Устанавливаем собранный модуль «${mod.name}» на проектное место.`,
      };
  }
}

export function describeScenario2Cue(
  title: string,
  phraseDetailed: string,
  phraseConcise: string,
  category: RecordedCueCategory,
  detail: NarrationDetailStyle,
): NarrationBuildResult {
  return {
    title,
    category,
    phrase: detail === 'detailed' ? phraseDetailed : phraseConcise,
  };
}

function formatSrtTimestamp(sec: number): string {
  const clamped = Math.max(0, sec);
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000) % 1000;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(hours)}:${pad2(mins)}:${pad2(secs)},${pad3(ms)}`;
}

export function formatShortClock(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function buildSrtSubtitles(cues: RecordedCue[]): string {
  if (cues.length === 0) return '';
  return cues
    .map((cue, idx) => {
      const nextCue = cues[idx + 1];
      const maxEnd = nextCue ? Math.max(cue.timeSec + 0.8, nextCue.timeSec - 0.15) : cue.timeSec + cue.durationSec;
      const endSec = Math.min(cue.timeSec + Math.max(2.2, cue.durationSec), maxEnd);
      return `${idx + 1}\n${formatSrtTimestamp(cue.timeSec)} --> ${formatSrtTimestamp(endSec)}\n${cue.phrase}\n`;
    })
    .join('\n');
}

export function buildNarrationText(cues: RecordedCue[], projectName: string): string {
  const header = `Сценарий обучающего ролика — ${projectName || 'ПРО100 Веб'}\n${'='.repeat(48)}\n`;
  if (cues.length === 0) {
    return `${header}\nДействия не зафиксированы.\n`;
  }
  const lines = cues.map(
    (c, idx) => `[${formatShortClock(c.timeSec)}] (${idx + 1}. ${c.title}) — ${c.phrase}`,
  );
  return `${header}\n${lines.join('\n')}\n`;
}
