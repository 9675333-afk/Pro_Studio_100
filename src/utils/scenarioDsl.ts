import { FACADE_PROFILES, FACADE_PROFILE_MAP } from '../data/facadeProfiles';
import { MATERIALS, MATERIAL_MAP } from '../data/materials';
import { RenderMode, RoomConfig, RoomFeature, SceneLuminaireType, SceneModule } from '../types/furniture';
import {
  AssemblySfxKind,
  NarrationDetailStyle,
  RecordedCueCategory,
  ScenarioAssembleStep,
  ScenarioCameraAnchor,
  ScenarioCameraPreset,
  ScenarioCameraStep,
  ScenarioCueStep,
  ScenarioDecorStep,
  ScenarioDecorTargetProp,
  ScenarioExplodeStep,
  ScenarioFacadesMotionStep,
  ScenarioFadeStep,
  ScenarioLightingMood,
  ScenarioOrder,
  ScenarioParallelStep,
  ScenarioPartStageGroup,
  ScenarioRole,
  ScenarioScriptV1,
  ScenarioSetFacadeProfileStep,
  ScenarioSetLightingStep,
  ScenarioSetMaterialStep,
  ScenarioSetRenderModeStep,
  ScenarioSfxStep,
  ScenarioStep,
  ScenarioStepPreviewItem,
  ScenarioTransitionEffect,
  ScenarioTransitionStep,
  ScenarioValidationResult,
  ScenarioVisibilityStep,
  ScenarioWaitStep,
  TargetSelector,
} from '../types/recording';
import { LUMINAIRE_PRESETS } from './sceneLighting';

export const SCENARIO_ROLE_LABELS: Record<ScenarioRole, string> = {
  all: 'Все модули',
  lower: 'Нижние тумбы',
  upper: 'Верхние шкафы',
  tall: 'Пеналы и высокие',
  countertops: 'Со столешницей',
  'with-facades': 'С фасадами',
  sink: 'Модуль мойки',
  oven: 'Модуль техники',
  wardrobe: 'Шкафы и гардероб',
  selected: 'Выбранный модуль',
};

const VALID_ROLES = new Set<ScenarioRole>([
  'all',
  'lower',
  'upper',
  'tall',
  'countertops',
  'with-facades',
  'sink',
  'oven',
  'wardrobe',
  'selected',
]);

const VALID_ORDERS = new Set<ScenarioOrder>([
  'left-to-right',
  'right-to-left',
  'by-number',
  'center-out',
]);

const VALID_STAGE_GROUPS = new Set<ScenarioPartStageGroup>([
  'carcass',
  'back',
  'interior',
  'facade',
  'countertop',
  'plinth',
  'handles',
]);

const VALID_RENDER_MODES = new Set<RenderMode>([
  'wireframe',
  'sketch',
  'hidden-line',
  'color',
  'color-contours',
  'textured',
  'translucent',
  'realistic',
]);

const VALID_LUMINAIRES = new Set<SceneLuminaireType>(LUMINAIRE_PRESETS.map((l) => l.id));

const VALID_TARGET_PROPS = new Set<ScenarioDecorTargetProp>([
  'furniture',
  'window',
  'countertop-props',
  'plant',
  'rug',
]);

const VALID_LIGHTING_MOODS = new Set<ScenarioLightingMood>([
  'studio',
  'golden-hour',
  'morning',
  'evening',
  'noir',
]);

const VALID_TRANSITION_EFFECTS = new Set<ScenarioTransitionEffect>([
  'fade-black',
  'fade-white',
  'cinema-bars',
  'iris',
  'curtain-wipe',
  'flash-glint',
]);

export const VALID_SCENARIO_SFX: Array<{ id: AssemblySfxKind; desc: string }> = [
  { id: 'part-slide', desc: 'Шелест скольжения детали ДСП' },
  { id: 'carcass-lock', desc: 'Щелчок фиксации корпуса / цоколя' },
  { id: 'euro-screw', desc: 'Шуруповёрт (стяжка евровинтом)' },
  { id: 'hammer-nail', desc: 'Удар молотка по гвоздю (задняя стенка)' },
  { id: 'shelf-slide', desc: 'Полка встаёт на полкодержатели' },
  { id: 'facade-hinge', desc: 'Навешивание фасада на петлю с доводчиком' },
  { id: 'module-install', desc: 'Установка готового модуля на место' },
  { id: 'dowel-insert', desc: 'Забивание деревянного шканта' },
  { id: 'wall-rail', desc: 'Монтаж настенной металлической шины' },
  { id: 'leg-attach', desc: 'Прикручивание кухонной опоры' },
  { id: 'router-cut', desc: 'Фрезеровка выпила столешницы' },
  { id: 'door-open', desc: 'Плавное открывание дверцы / ящика' },
  { id: 'door-close', desc: 'Закрывание дверцы с доводчиком' },
  { id: 'light-switch', desc: 'Переключение светильника шоурума' },
  { id: 'decor-swap', desc: 'Смена декора / цвета' },
];

const VALID_SFX_SET = new Set<AssemblySfxKind>(VALID_SCENARIO_SFX.map((s) => s.id));

const VALID_CUE_CATEGORIES = new Set<RecordedCueCategory>([
  'module',
  'move',
  'material',
  'dimension',
  'camera',
  'drawing',
  'room',
  'section',
]);

export function classifyScenarioModuleTier(mod: SceneModule): 'tall' | 'upper' | 'lower' {
  if (mod.h >= 1500) return 'tall';
  if (mod.y >= 880 && !mod.hasPlinth) return 'upper';
  return 'lower';
}

export function resolveScenarioTargets(
  modules: SceneModule[],
  selectedId: string | null,
  selector?: TargetSelector,
): SceneModule[] {
  const role: ScenarioRole = selector?.role ?? 'all';
  const visibleMods = modules.filter((m) => m.visible);

  let matched: SceneModule[];
  switch (role) {
    case 'all':
      matched = [...visibleMods];
      break;
    case 'lower':
      matched = visibleMods.filter((m) => classifyScenarioModuleTier(m) === 'lower');
      break;
    case 'upper':
      matched = visibleMods.filter((m) => classifyScenarioModuleTier(m) === 'upper');
      break;
    case 'tall':
      matched = visibleMods.filter((m) => classifyScenarioModuleTier(m) === 'tall');
      break;
    case 'countertops':
      matched = visibleMods.filter((m) => m.hasCountertop || m.kind === 'countertop-board');
      break;
    case 'with-facades':
      matched = visibleMods.filter((m) => m.doorCount > 0 || m.drawerCount > 0);
      break;
    case 'sink':
      matched = visibleMods.filter((m) => m.hasSink || m.kind === 'sink-cabinet');
      break;
    case 'oven':
      matched = visibleMods.filter((m) => m.hasOven || m.kind === 'oven-cabinet');
      break;
    case 'wardrobe':
      matched = visibleMods.filter(
        (m) =>
          m.kind === 'wardrobe-hinged' ||
          m.kind === 'wardrobe-sliding' ||
          m.kind === 'tall-pantry' ||
          m.kind === 'dresser',
      );
      break;
    case 'selected':
      matched = selectedId ? visibleMods.filter((m) => m.id === selectedId) : [];
      break;
    default:
      matched = [...visibleMods];
      break;
  }

  const order: ScenarioOrder = selector?.order ?? 'left-to-right';
  if (order === 'left-to-right') {
    matched.sort((a, b) => (Math.abs(a.x - b.x) > 30 ? a.x - b.x : a.z - b.z));
  } else if (order === 'right-to-left') {
    matched.sort((a, b) => (Math.abs(a.x - b.x) > 30 ? b.x - a.x : a.z - b.z));
  } else if (order === 'center-out' && matched.length > 1) {
    const cx = matched.reduce((s, m) => s + m.x, 0) / matched.length;
    const cz = matched.reduce((s, m) => s + m.z, 0) / matched.length;
    matched.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
  }
  // 'by-number' retains existing modules[] array order

  if (typeof selector?.index === 'number' && Number.isFinite(selector.index)) {
    const idx = Math.trunc(selector.index);
    return idx >= 0 && idx < matched.length ? [matched[idx]] : [];
  }

  if (selector?.slice) {
    const start = Math.max(0, Math.trunc(selector.slice.start ?? 0));
    const count =
      typeof selector.slice.count === 'number' && Number.isFinite(selector.slice.count)
        ? Math.max(0, Math.trunc(selector.slice.count))
        : matched.length - start;
    return matched.slice(start, start + count);
  }

  return matched;
}

export function formatTargetSummary(selector?: TargetSelector): string {
  if (!selector) return 'Сцена';
  const base = SCENARIO_ROLE_LABELS[selector.role] ?? selector.role;
  if (typeof selector.index === 'number') {
    return `${base} #${selector.index + 1}`;
  }
  if (selector.slice) {
    const st = (selector.slice.start ?? 0) + 1;
    const cnt = selector.slice.count;
    return cnt !== undefined ? `${base} [${st}..${st + cnt - 1}]` : `${base} [с ${st}]`;
  }
  return base;
}

export function extractJsonFromAiText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace > 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1).trim();
  }
  return trimmed;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function clampNum(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

function validateTargetSelector(
  raw: unknown,
  path: string,
  errors: string[],
): TargetSelector | undefined {
  if (!isPlainObject(raw)) {
    errors.push(`${path}: target должен быть объектом { "role": "..." }`);
    return undefined;
  }
  const role = raw.role as ScenarioRole;
  if (!VALID_ROLES.has(role)) {
    errors.push(`${path}: неизвестная роль target.role="${String(raw.role)}"`);
    return undefined;
  }
  const res: TargetSelector = { role };
  if (raw.order !== undefined) {
    if (!VALID_ORDERS.has(raw.order as ScenarioOrder)) {
      errors.push(`${path}: неизвестная сортировка target.order="${String(raw.order)}"`);
    } else {
      res.order = raw.order as ScenarioOrder;
    }
  }
  if (raw.index !== undefined) {
    if (typeof raw.index !== 'number' || !Number.isFinite(raw.index)) {
      errors.push(`${path}: target.index должен быть числом`);
    } else {
      res.index = Math.trunc(raw.index);
    }
  }
  if (raw.slice !== undefined) {
    if (!isPlainObject(raw.slice)) {
      errors.push(`${path}: target.slice должен быть объектом { start?, count? }`);
    } else {
      res.slice = {
        start: typeof raw.slice.start === 'number' ? Math.max(0, Math.trunc(raw.slice.start)) : undefined,
        count: typeof raw.slice.count === 'number' ? Math.max(0, Math.trunc(raw.slice.count)) : undefined,
      };
    }
  }
  return res;
}

function validateAndEstimateStep(
  raw: unknown,
  indexPath: string,
  modules: SceneModule[],
  selectedId: string | null,
  errors: string[],
  globalWarnings: string[],
): { step: ScenarioStep | null; estMs: number; label: string; targetSummary?: string; matchedCount?: number; warnings: string[] } {
  const stepWarnings: string[] = [];
  if (!isPlainObject(raw)) {
    errors.push(`Шаг ${indexPath}: ожидался JSON-объект`);
    return { step: null, estMs: 0, label: 'Ошибка шага', warnings: stepWarnings };
  }

  const type = raw.type;
  if (typeof type !== 'string') {
    errors.push(`Шаг ${indexPath}: отсутствует поле "type"`);
    return { step: null, estMs: 0, label: 'Нет type', warnings: stepWarnings };
  }

  switch (type) {
    case 'cue': {
      const phrase = typeof raw.phrase === 'string' ? raw.phrase.trim() : '';
      if (!phrase) {
        errors.push(`Шаг ${indexPath} (cue): пустое поле "phrase"`);
        return { step: null, estMs: 0, label: 'Реплика', warnings: stepWarnings };
      }
      const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Комментарий';
      const concisePhrase = typeof raw.concisePhrase === 'string' ? raw.concisePhrase.trim() : undefined;
      const category = VALID_CUE_CATEGORIES.has(raw.category as RecordedCueCategory)
        ? (raw.category as RecordedCueCategory)
        : 'module';
      const speak = typeof raw.speak === 'boolean' ? raw.speak : true;
      const waitForSpeech = typeof raw.waitForSpeech === 'boolean' ? raw.waitForSpeech : false;
      const defaultDur = waitForSpeech ? Math.max(1800, Math.min(7500, phrase.length * 65)) : 400;
      const durationMs = clampNum(raw.durationMs, defaultDur, 0, 20000);
      const step: ScenarioCueStep = {
        type: 'cue',
        title,
        phrase,
        concisePhrase,
        category,
        speak,
        waitForSpeech,
        durationMs,
      };
      return {
        step,
        estMs: durationMs,
        label: `Титр: ${title}`,
        warnings: stepWarnings,
      };
    }

    case 'sfx': {
      const sound = raw.sound as AssemblySfxKind;
      if (!VALID_SFX_SET.has(sound)) {
        errors.push(`Шаг ${indexPath} (sfx): неизвестный звук "${String(raw.sound)}"`);
        return { step: null, estMs: 0, label: 'Звук', warnings: stepWarnings };
      }
      const count = Math.trunc(clampNum(raw.count, 1, 1, 12));
      const staggerMs = clampNum(raw.staggerMs, 140, 20, 2000);
      const durationMs = clampNum(raw.durationMs, count > 1 ? count * staggerMs + 150 : 220, 0, 15000);
      const step: ScenarioSfxStep = {
        type: 'sfx',
        sound,
        variant: typeof raw.variant === 'number' ? Math.trunc(raw.variant) : 0,
        count,
        staggerMs,
        durationMs,
      };
      return {
        step,
        estMs: durationMs,
        label: `Звук: ${sound}${count > 1 ? ` ×${count}` : ''}`,
        warnings: stepWarnings,
      };
    }

    case 'camera': {
      const validCamPresets: ScenarioCameraPreset[] = [
        'focus',
        'room-overview',
        'orbit',
        'orbit-360',
        'pendulum',
        'glide',
        'dolly',
        'crane',
        'close-up',
        'macro-texture',
        'bevel-glint',
        'window-breeze',
      ];
      const anchorIdRaw =
        typeof raw.anchorId === 'number'
          ? raw.anchorId
          : typeof raw.anchor === 'number'
            ? raw.anchor
            : undefined;
      const endAnchorIdRaw =
        typeof raw.endAnchorId === 'number'
          ? raw.endAnchorId
          : typeof raw.endAnchor === 'number'
            ? raw.endAnchor
            : undefined;
      const anchorId =
        anchorIdRaw !== undefined && Number.isFinite(anchorIdRaw)
          ? Math.max(1, Math.min(99, Math.round(anchorIdRaw)))
          : undefined;
      const endAnchorId =
        endAnchorIdRaw !== undefined && Number.isFinite(endAnchorIdRaw)
          ? Math.max(1, Math.min(99, Math.round(endAnchorIdRaw)))
          : undefined;
      const preset = (raw.preset ?? (anchorId !== undefined ? 'focus' : undefined)) as ScenarioCameraPreset;
      if (!validCamPresets.includes(preset)) {
        errors.push(`Шаг ${indexPath} (camera): неизвестный preset="${String(raw.preset)}"`);
        return { step: null, estMs: 0, label: 'Камера', warnings: stepWarnings };
      }
      let target: TargetSelector | undefined;
      let endTarget: TargetSelector | undefined;
      let matchedCount: number | undefined;
      let targetSummary: string | undefined;
      if (raw.target !== undefined) {
        target = validateTargetSelector(raw.target, `Шаг ${indexPath} (camera.target)`, errors);
        if (target) {
          const hits = resolveScenarioTargets(modules, selectedId, target);
          matchedCount = hits.length;
          targetSummary = formatTargetSummary(target);
          if (hits.length === 0) {
            stepWarnings.push(`В проекте нет модулей для цели "${targetSummary}" — камера наведётся на сцену.`);
          }
        }
      }
      if (raw.endTarget !== undefined) {
        endTarget = validateTargetSelector(raw.endTarget, `Шаг ${indexPath} (camera.endTarget)`, errors);
      }
      const targetProp = VALID_TARGET_PROPS.has(raw.targetProp as ScenarioDecorTargetProp)
        ? (raw.targetProp as ScenarioDecorTargetProp)
        : undefined;
      if (targetProp && targetProp !== 'furniture' && !targetSummary) {
        const propRu: Record<ScenarioDecorTargetProp, string> = {
          furniture: 'Мебель',
          window: 'Окно и штора',
          'countertop-props': 'Сервировка',
          plant: 'Растение',
          rug: 'Ковёр',
        };
        targetSummary = propRu[targetProp];
      }
      const defaultDur =
        preset === 'orbit-360'
          ? 7800
          : preset === 'glide' || preset === 'crane' || preset === 'dolly'
            ? 3400
            : preset === 'orbit' ||
                preset === 'pendulum' ||
                preset === 'bevel-glint' ||
                preset === 'window-breeze'
              ? 3200
              : preset === 'macro-texture'
                ? 2800
                : 1300;
      const durationMs = clampNum(raw.durationMs, defaultDur, 150, 60000);
      const blocking = typeof raw.blocking === 'boolean' ? raw.blocking : true;
      const easing =
        raw.easing === 'linear' ||
        raw.easing === 'ease-in-out' ||
        raw.easing === 'ease-out' ||
        raw.easing === 'ease-in'
          ? raw.easing
          : undefined;
      if (anchorId !== undefined) {
        targetSummary =
          endAnchorId !== undefined
            ? `Ракурс ${anchorId} → ${endAnchorId}`
            : `Ракурс ${anchorId}`;
      }
      const step: ScenarioCameraStep = {
        type: 'camera',
        preset,
        anchorId,
        endAnchorId,
        target,
        endTarget,
        targetProp,
        focusYFrac: typeof raw.focusYFrac === 'number' ? clampNum(raw.focusYFrac, 0.5, 0, 1) : undefined,
        azimuthDeg: typeof raw.azimuthDeg === 'number' ? raw.azimuthDeg : undefined,
        endAzimuthDeg: typeof raw.endAzimuthDeg === 'number' ? raw.endAzimuthDeg : undefined,
        elevationM: typeof raw.elevationM === 'number' ? clampNum(raw.elevationM, 0.45, -1.5, 4.5) : undefined,
        endElevationM: typeof raw.endElevationM === 'number' ? clampNum(raw.endElevationM, 0.45, -1.5, 4.5) : undefined,
        distanceFactor: typeof raw.distanceFactor === 'number' ? clampNum(raw.distanceFactor, 1, 0.2, 3.2) : undefined,
        endDistanceFactor:
          typeof raw.endDistanceFactor === 'number' ? clampNum(raw.endDistanceFactor, 1, 0.2, 3.2) : undefined,
        fovDeg: typeof raw.fovDeg === 'number' ? clampNum(raw.fovDeg, 42, 16, 75) : undefined,
        endFovDeg: typeof raw.endFovDeg === 'number' ? clampNum(raw.endFovDeg, 42, 16, 75) : undefined,
        rollDeg: typeof raw.rollDeg === 'number' ? clampNum(raw.rollDeg, 0, -45, 45) : undefined,
        endRollDeg: typeof raw.endRollDeg === 'number' ? clampNum(raw.endRollDeg, 0, -45, 45) : undefined,
        orbitSweepDeg: typeof raw.orbitSweepDeg === 'number' ? clampNum(raw.orbitSweepDeg, 45, -720, 720) : undefined,
        oscillateCycles:
          typeof raw.oscillateCycles === 'number' ? clampNum(raw.oscillateCycles, 1, 0.5, 6) : undefined,
        handheld: typeof raw.handheld === 'number' ? clampNum(raw.handheld, 0, 0, 1) : undefined,
        easing,
        durationMs,
        blocking,
      };
      const presetRu: Record<ScenarioCameraPreset, string> = {
        focus: 'Фокус камеры',
        'room-overview': 'Общий план',
        orbit: 'Облёт камеры',
        'orbit-360': 'Полный облёт 360°',
        pendulum: 'Камера-маятник',
        glide: 'Проезд-панорама',
        dolly: 'Наезд / отлёт',
        crane: 'Кран вверх / вниз',
        'close-up': 'Крупный план',
        'macro-texture': 'Макро текстуры',
        'bevel-glint': 'Блик на фаске',
        'window-breeze': 'Окно и штора',
      };
      return {
        step,
        estMs: blocking ? durationMs : 120,
        label: blocking ? presetRu[preset] : `${presetRu[preset]} (фон)`,
        targetSummary,
        matchedCount,
        warnings: stepWarnings,
      };
    }

    case 'visibility': {
      const target = validateTargetSelector(raw.target, `Шаг ${indexPath} (visibility)`, errors);
      if (!target) return { step: null, estMs: 0, label: 'Видимость', warnings: stepWarnings };
      const visible = typeof raw.visible === 'boolean' ? raw.visible : true;
      let stages: ScenarioPartStageGroup[] | undefined;
      if (Array.isArray(raw.stages)) {
        stages = raw.stages.filter((s): s is ScenarioPartStageGroup =>
          VALID_STAGE_GROUPS.has(s as ScenarioPartStageGroup),
        );
      }
      const staggerMs = clampNum(raw.staggerMs, 0, 0, 3000);
      const hits = resolveScenarioTargets(modules, selectedId, target);
      const targetSummary = formatTargetSummary(target);
      const defaultDur = staggerMs > 0 && hits.length > 1 ? hits.length * staggerMs + 250 : 220;
      const durationMs = clampNum(raw.durationMs, defaultDur, 50, 20000);
      const step: ScenarioVisibilityStep = {
        type: 'visibility',
        target,
        visible,
        stages,
        staggerMs,
        durationMs,
      };
      return {
        step,
        estMs: durationMs,
        label: visible ? 'Показать элементы' : 'Скрыть элементы',
        targetSummary,
        matchedCount: hits.length,
        warnings: stepWarnings,
      };
    }

    case 'assemble': {
      const target = validateTargetSelector(raw.target, `Шаг ${indexPath} (assemble)`, errors);
      if (!target) return { step: null, estMs: 0, label: 'Сборка', warnings: stepWarnings };
      const mode =
        raw.mode === 'part-by-part' || raw.mode === 'tier-cascade' || raw.mode === 'instant'
          ? raw.mode
          : 'part-by-part';
      let stages: ScenarioPartStageGroup[] | undefined;
      if (Array.isArray(raw.stages)) {
        stages = raw.stages.filter((s): s is ScenarioPartStageGroup =>
          VALID_STAGE_GROUPS.has(s as ScenarioPartStageGroup),
        );
      }
      const stepDurationMs = clampNum(
        raw.stepDurationMs,
        mode === 'tier-cascade' ? 2200 : mode === 'instant' ? 350 : 3600,
        200,
        15000,
      );
      const staggerMs = clampNum(raw.staggerMs, mode === 'tier-cascade' ? 260 : 0, 0, 4000);
      const withFasteners = typeof raw.withFasteners === 'boolean' ? raw.withFasteners : true;
      const withWallRail = typeof raw.withWallRail === 'boolean' ? raw.withWallRail : target.role === 'upper';
      const withPlinth = typeof raw.withPlinth === 'boolean' ? raw.withPlinth : false;
      const hits = resolveScenarioTargets(modules, selectedId, target);
      const targetSummary = formatTargetSummary(target);
      if (hits.length === 0) {
        stepWarnings.push(`Нет модулей «${targetSummary}» — шаг будет пропущен.`);
      }
      let estMs = 0;
      if (hits.length > 0) {
        if (mode === 'part-by-part') {
          estMs = hits.length * stepDurationMs + (withWallRail && target.role === 'upper' ? 1200 : 0) + (withPlinth ? 1100 : 0);
        } else if (mode === 'tier-cascade') {
          estMs = stepDurationMs + Math.max(0, hits.length - 1) * staggerMs + (withPlinth ? 1100 : 0);
        } else {
          estMs = stepDurationMs;
        }
      }
      const step: ScenarioAssembleStep = {
        type: 'assemble',
        target,
        mode,
        withFasteners,
        withWallRail,
        withPlinth,
        stages,
        staggerMs,
        stepDurationMs,
      };
      return {
        step,
        estMs,
        label:
          mode === 'part-by-part'
            ? 'Подетальная сборка'
            : mode === 'tier-cascade'
              ? 'Каскадная установка'
              : 'Быстрая сборка',
        targetSummary,
        matchedCount: hits.length,
        warnings: stepWarnings,
      };
    }

    case 'facades-motion': {
      const target = validateTargetSelector(raw.target, `Шаг ${indexPath} (facades-motion)`, errors);
      if (!target) return { step: null, estMs: 0, label: 'Движение фасадов', warnings: stepWarnings };
      const action = raw.action === 'open' || raw.action === 'close' || raw.action === 'wave' ? raw.action : 'wave';
      const angleDeg = clampNum(raw.angleDeg, 64, 5, 110);
      const drawerPullMm = clampNum(raw.drawerPullMm, 270, 40, 480);
      const staggerMs = clampNum(raw.staggerMs, 140, 0, 1500);
      const durationMs = clampNum(raw.durationMs, action === 'wave' ? 3200 : 1400, 300, 15000);
      const hits = resolveScenarioTargets(modules, selectedId, target);
      const targetSummary = formatTargetSummary(target);
      const step: ScenarioFacadesMotionStep = {
        type: 'facades-motion',
        target,
        action,
        angleDeg,
        drawerPullMm,
        staggerMs,
        durationMs,
      };
      const actRu = action === 'wave' ? 'Волна фасадов и ящиков' : action === 'open' ? 'Открыть фасады' : 'Закрыть фасады';
      return {
        step,
        estMs: hits.length > 0 ? durationMs : 0,
        label: actRu,
        targetSummary,
        matchedCount: hits.length,
        warnings: stepWarnings,
      };
    }

    case 'set-material': {
      const target = validateTargetSelector(raw.target, `Шаг ${indexPath} (set-material)`, errors);
      if (!target) return { step: null, estMs: 0, label: 'Смена материала', warnings: stepWarnings };
      const slot = raw.slot === 'body' || raw.slot === 'front' || raw.slot === 'top' ? raw.slot : 'front';
      const materialId = typeof raw.materialId === 'string' ? raw.materialId.trim() : '';
      if (!materialId) {
        errors.push(`Шаг ${indexPath} (set-material): не указан materialId`);
        return { step: null, estMs: 0, label: 'Материал', warnings: stepWarnings };
      }
      if (!MATERIAL_MAP[materialId]) {
        const msg = `Шаг ${indexPath}: неизвестный materialId="${materialId}" (шаг пропустит подмену или подставит ближайший).`;
        stepWarnings.push(msg);
        globalWarnings.push(msg);
      }
      const sfx =
        raw.sfx === false
          ? false
          : VALID_SFX_SET.has(raw.sfx as AssemblySfxKind)
            ? (raw.sfx as AssemblySfxKind)
            : 'decor-swap';
      const durationMs = clampNum(raw.durationMs, 1100, 250, 10000);
      const hits = resolveScenarioTargets(modules, selectedId, target);
      const matName = MATERIAL_MAP[materialId]?.name ?? materialId;
      const slotRu = slot === 'body' ? 'корпус' : slot === 'top' ? 'столешница' : 'фасад';
      const step: ScenarioSetMaterialStep = {
        type: 'set-material',
        target,
        slot,
        materialId,
        sfx,
        durationMs,
      };
      return {
        step,
        estMs: hits.length > 0 ? durationMs : 0,
        label: `Декор (${slotRu}): ${matName}`,
        targetSummary: formatTargetSummary(target),
        matchedCount: hits.length,
        warnings: stepWarnings,
      };
    }

    case 'set-facade-profile': {
      const target = validateTargetSelector(raw.target, `Шаг ${indexPath} (set-facade-profile)`, errors);
      if (!target) return { step: null, estMs: 0, label: 'Профиль фасада', warnings: stepWarnings };
      const frontStyle = raw.frontStyle === 'flat' || raw.frontStyle === 'profile-classic' ? raw.frontStyle : 'profile-classic';
      const frontProfileId = typeof raw.frontProfileId === 'string' ? raw.frontProfileId.trim() : undefined;
      if (frontStyle === 'profile-classic' && frontProfileId && !FACADE_PROFILE_MAP[frontProfileId]) {
        const msg = `Шаг ${indexPath}: неизвестный frontProfileId="${frontProfileId}".`;
        stepWarnings.push(msg);
        globalWarnings.push(msg);
      }
      const sfx =
        raw.sfx === false
          ? false
          : VALID_SFX_SET.has(raw.sfx as AssemblySfxKind)
            ? (raw.sfx as AssemblySfxKind)
            : 'decor-swap';
      const durationMs = clampNum(raw.durationMs, 1100, 250, 10000);
      const hits = resolveScenarioTargets(modules, selectedId, target);
      const profName =
        frontStyle === 'flat'
          ? 'Гладкий'
          : FACADE_PROFILE_MAP[frontProfileId ?? 'fiesta-classic']?.shortName ?? frontProfileId ?? 'Филёнка';
      const step: ScenarioSetFacadeProfileStep = {
        type: 'set-facade-profile',
        target,
        frontStyle,
        frontProfileId,
        sfx,
        durationMs,
      };
      return {
        step,
        estMs: hits.length > 0 ? durationMs : 0,
        label: `Фасад: ${profName}`,
        targetSummary: formatTargetSummary(target),
        matchedCount: hits.length,
        warnings: stepWarnings,
      };
    }

    case 'set-render-mode': {
      const mode = raw.mode as RenderMode;
      if (!VALID_RENDER_MODES.has(mode)) {
        errors.push(`Шаг ${indexPath} (set-render-mode): неизвестный режим "${String(raw.mode)}"`);
        return { step: null, estMs: 0, label: 'Режим 3D', warnings: stepWarnings };
      }
      const durationMs = clampNum(raw.durationMs, 900, 200, 10000);
      const step: ScenarioSetRenderModeStep = {
        type: 'set-render-mode',
        mode,
        durationMs,
      };
      const rmRu: Record<RenderMode, string> = {
        wireframe: 'Каркас',
        sketch: 'Эскиз',
        'hidden-line': 'Скрытые линии',
        color: 'Цвета',
        'color-contours': 'Контуры',
        textured: 'Текстуры',
        translucent: 'Прозрачный',
        realistic: 'Фотореализм',
      };
      return {
        step,
        estMs: durationMs,
        label: `Режим 3D: ${rmRu[mode]}`,
        warnings: stepWarnings,
      };
    }

    case 'set-lighting': {
      let luminaireType: SceneLuminaireType | undefined;
      if (raw.luminaireType !== undefined) {
        if (!VALID_LUMINAIRES.has(raw.luminaireType as SceneLuminaireType)) {
          errors.push(`Шаг ${indexPath} (set-lighting): неизвестный luminaireType="${String(raw.luminaireType)}"`);
          return { step: null, estMs: 0, label: 'Свет', warnings: stepWarnings };
        }
        luminaireType = raw.luminaireType as SceneLuminaireType;
      }
      const mood = VALID_LIGHTING_MOODS.has(raw.mood as ScenarioLightingMood)
        ? (raw.mood as ScenarioLightingMood)
        : undefined;
      const sfx =
        raw.sfx === false
          ? false
          : VALID_SFX_SET.has(raw.sfx as AssemblySfxKind)
            ? (raw.sfx as AssemblySfxKind)
            : 'light-switch';
      const durationMs = clampNum(raw.durationMs, 1400, 150, 30000);
      const blocking = typeof raw.blocking === 'boolean' ? raw.blocking : true;
      const animate = typeof raw.animate === 'boolean' ? raw.animate : true;
      const step: ScenarioSetLightingStep = {
        type: 'set-lighting',
        mood,
        luminaireType,
        lightIntensity: typeof raw.lightIntensity === 'number' ? clampNum(raw.lightIntensity, 1.05, 0.1, 2.5) : undefined,
        colorTempK: typeof raw.colorTempK === 'number' ? Math.round(clampNum(raw.colorTempK, 4200, 2200, 7500)) : undefined,
        exposure: typeof raw.exposure === 'number' ? clampNum(raw.exposure, 1.06, 0.7, 1.6) : undefined,
        envIntensity: typeof raw.envIntensity === 'number' ? clampNum(raw.envIntensity, 0.55, 0, 1.5) : undefined,
        sunIntensity: typeof raw.sunIntensity === 'number' ? clampNum(raw.sunIntensity, 1.0, 0, 3.8) : undefined,
        sunAzimuthDeg: typeof raw.sunAzimuthDeg === 'number' ? clampNum(raw.sunAzimuthDeg, 38, 0, 360) : undefined,
        sunElevationDeg: typeof raw.sunElevationDeg === 'number' ? clampNum(raw.sunElevationDeg, 48, 5, 85) : undefined,
        sunColorTempK:
          typeof raw.sunColorTempK === 'number' ? Math.round(clampNum(raw.sunColorTempK, 4800, 1800, 7500)) : undefined,
        rakingIntensity:
          typeof raw.rakingIntensity === 'number' ? clampNum(raw.rakingIntensity, 0.65, 0, 4.5) : undefined,
        rakingAzimuthDeg:
          typeof raw.rakingAzimuthDeg === 'number' ? clampNum(raw.rakingAzimuthDeg, 62, -180, 180) : undefined,
        rimIntensity: typeof raw.rimIntensity === 'number' ? clampNum(raw.rimIntensity, 0.45, 0, 2.5) : undefined,
        backlightEnabled: typeof raw.backlightEnabled === 'boolean' ? raw.backlightEnabled : undefined,
        backlightIntensity:
          typeof raw.backlightIntensity === 'number' ? clampNum(raw.backlightIntensity, 1.25, 0.1, 2.5) : undefined,
        backlightColorTempK:
          typeof raw.backlightColorTempK === 'number'
            ? Math.round(clampNum(raw.backlightColorTempK, 3500, 2200, 7500))
            : undefined,
        backlightSpread:
          typeof raw.backlightSpread === 'number' ? clampNum(raw.backlightSpread, 1.15, 0.5, 2.0) : undefined,
        windowLightEnabled: typeof raw.windowLightEnabled === 'boolean' ? raw.windowLightEnabled : undefined,
        windowLightIntensity:
          typeof raw.windowLightIntensity === 'number' ? clampNum(raw.windowLightIntensity, 1.2, 0, 2.5) : undefined,
        windowLightTempK:
          typeof raw.windowLightTempK === 'number' ? Math.round(clampNum(raw.windowLightTempK, 5600, 2700, 7500)) : undefined,
        shadowSoftness: typeof raw.shadowSoftness === 'number' ? clampNum(raw.shadowSoftness, 2.2, 1, 5) : undefined,
        shadowsEnabled: typeof raw.shadowsEnabled === 'boolean' ? raw.shadowsEnabled : undefined,
        animate,
        blocking,
        sfx,
        durationMs,
      };
      const moodRu: Record<ScenarioLightingMood, string> = {
        studio: 'Студия',
        morning: 'Утро',
        'golden-hour': 'Золотой час',
        evening: 'Вечер',
        noir: 'Нуар',
      };
      const lumName = mood
        ? moodRu[mood]
        : luminaireType
          ? LUMINAIRE_PRESETS.find((l) => l.id === luminaireType)?.name ?? luminaireType
          : step.rakingAzimuthDeg !== undefined
            ? `Блик ${Math.round(step.rakingAzimuthDeg)}°`
            : step.sunAzimuthDeg !== undefined
              ? `Солнце ${Math.round(step.sunAzimuthDeg)}°`
              : step.colorTempK
                ? `${step.colorTempK}K`
                : 'Световая сцена';
      return {
        step,
        estMs: blocking ? durationMs : 120,
        label: blocking ? `Свет: ${lumName}` : `Свет (фон): ${lumName}`,
        warnings: stepWarnings,
      };
    }

    case 'explode': {
      let target: TargetSelector | undefined;
      if (raw.target !== undefined) {
        target = validateTargetSelector(raw.target, `Шаг ${indexPath} (explode)`, errors);
        if (!target) return { step: null, estMs: 0, label: 'Разнесённый вид', warnings: stepWarnings };
      } else {
        target = { role: 'all', order: 'left-to-right' };
      }
      const collapseAtEnd = typeof raw.collapseAtEnd === 'boolean' ? raw.collapseAtEnd : true;
      const holdMs = clampNum(raw.holdMs, collapseAtEnd ? 850 : 300, 0, 12000);
      const durationMs = clampNum(raw.durationMs, collapseAtEnd ? 2600 : 1400, 600, 20000);
      const factor = clampNum(raw.factor, 1.0, 0.2, 2.5);
      const distanceMm = clampNum(raw.distanceMm, 240, 60, 700);
      const sfx =
        raw.sfx === false
          ? false
          : VALID_SFX_SET.has(raw.sfx as AssemblySfxKind)
            ? (raw.sfx as AssemblySfxKind)
            : 'part-slide';
      const hits = resolveScenarioTargets(modules, selectedId, target);
      const targetSummary = formatTargetSummary(target);
      const step: ScenarioExplodeStep = {
        type: 'explode',
        target,
        factor,
        distanceMm,
        collapseAtEnd,
        holdMs,
        durationMs,
        sfx,
      };
      return {
        step,
        estMs: hits.length > 0 ? durationMs : 0,
        label: collapseAtEnd ? 'Разнесённый вид (CAD)' : 'Разнести детали',
        targetSummary,
        matchedCount: hits.length,
        warnings: stepWarnings,
      };
    }

    case 'decor': {
      const blocking = typeof raw.blocking === 'boolean' ? raw.blocking : true;
      const durationMs = clampNum(raw.durationMs, 350, 50, 20000);
      const step: ScenarioDecorStep = {
        type: 'decor',
        windowBreeze: typeof raw.windowBreeze === 'boolean' ? raw.windowBreeze : undefined,
        windowOpenAngleDeg:
          typeof raw.windowOpenAngleDeg === 'number' ? clampNum(raw.windowOpenAngleDeg, 26, 0, 60) : undefined,
        windStrength: typeof raw.windStrength === 'number' ? clampNum(raw.windStrength, 0.85, 0, 2.2) : undefined,
        curtainColor: typeof raw.curtainColor === 'string' && raw.curtainColor.trim() ? raw.curtainColor.trim() : undefined,
        countertopProps: typeof raw.countertopProps === 'boolean' ? raw.countertopProps : undefined,
        steam: typeof raw.steam === 'boolean' ? raw.steam : undefined,
        plant: typeof raw.plant === 'boolean' ? raw.plant : undefined,
        rug: typeof raw.rug === 'boolean' ? raw.rug : undefined,
        pendantLamps: typeof raw.pendantLamps === 'boolean' ? raw.pendantLamps : undefined,
        sunbeams: typeof raw.sunbeams === 'boolean' ? raw.sunbeams : undefined,
        dustMotes: typeof raw.dustMotes === 'boolean' ? raw.dustMotes : undefined,
        clearAll: typeof raw.clearAll === 'boolean' ? raw.clearAll : undefined,
        durationMs,
        blocking,
      };
      const tags: string[] = [];
      if (step.clearAll) tags.push('убрать декор');
      if (step.windowBreeze) tags.push('окно + ветер');
      if (step.sunbeams) tags.push('лучи солнца');
      if (step.countertopProps) tags.push('сервировка');
      if (step.plant) tags.push('растение');
      if (step.rug) tags.push('ковёр');
      if (step.pendantLamps) tags.push('подвесы');
      return {
        step,
        estMs: blocking ? durationMs : 80,
        label: tags.length > 0 ? `Декор: ${tags.slice(0, 2).join(', ')}` : 'Живой декор и ветер',
        warnings: stepWarnings,
      };
    }

    case 'transition': {
      const effect = raw.effect as ScenarioTransitionEffect;
      if (!VALID_TRANSITION_EFFECTS.has(effect)) {
        errors.push(`Шаг ${indexPath} (transition): неизвестный effect="${String(raw.effect)}"`);
        return { step: null, estMs: 0, label: 'Переход', warnings: stepWarnings };
      }
      const blocking = typeof raw.blocking === 'boolean' ? raw.blocking : true;
      const durationMs = clampNum(raw.durationMs, effect === 'flash-glint' ? 650 : 950, 120, 12000);
      const step: ScenarioTransitionStep = {
        type: 'transition',
        effect,
        fromAlpha: typeof raw.fromAlpha === 'number' ? clampNum(raw.fromAlpha, 0, 0, 1) : undefined,
        toAlpha: typeof raw.toAlpha === 'number' ? clampNum(raw.toAlpha, 1, 0, 1) : undefined,
        barsRatio: typeof raw.barsRatio === 'number' ? clampNum(raw.barsRatio, 1, 0, 1) : undefined,
        durationMs,
        blocking,
      };
      const fxRu: Record<ScenarioTransitionEffect, string> = {
        'fade-black': 'Затемнение',
        'fade-white': 'Белая вспышка',
        'cinema-bars': 'Кинорамка 2.39:1',
        iris: 'Диафрагма (Iris)',
        'curtain-wipe': 'Шторки перехода',
        'flash-glint': 'Вспышка-блик',
      };
      return {
        step,
        estMs: blocking ? durationMs : 80,
        label: blocking ? fxRu[effect] : `${fxRu[effect]} (фон)`,
        warnings: stepWarnings,
      };
    }

    case 'fade': {
      const toAlpha = clampNum(raw.toAlpha, 1, 0, 1);
      const fromAlpha = typeof raw.fromAlpha === 'number' ? clampNum(raw.fromAlpha, 0, 0, 1) : undefined;
      const durationMs = clampNum(raw.durationMs, 1400, 100, 8000);
      const step: ScenarioFadeStep = {
        type: 'fade',
        fromAlpha,
        toAlpha,
        durationMs,
      };
      return {
        step,
        estMs: durationMs,
        label: toAlpha >= 0.5 ? 'Затемнение экрана' : 'Появление из темноты',
        warnings: stepWarnings,
      };
    }

    case 'wait': {
      const durationMs = clampNum(raw.durationMs, 1000, 50, 30000);
      const step: ScenarioWaitStep = { type: 'wait', durationMs };
      return {
        step,
        estMs: durationMs,
        label: `Пауза ${(durationMs / 1000).toFixed(1)} с`,
        warnings: stepWarnings,
      };
    }

    case 'parallel': {
      if (!Array.isArray(raw.steps) || raw.steps.length === 0) {
        errors.push(`Шаг ${indexPath} (parallel): массив steps пустой`);
        return { step: null, estMs: 0, label: 'Параллельно', warnings: stepWarnings };
      }
      const subSteps: ScenarioStep[] = [];
      let maxMs = 0;
      let totalMatched: number | undefined;
      raw.steps.forEach((sub, j) => {
        const res = validateAndEstimateStep(
          sub,
          `${indexPath}.${j + 1}`,
          modules,
          selectedId,
          errors,
          globalWarnings,
        );
        if (res.step) {
          subSteps.push(res.step);
          maxMs = Math.max(maxMs, res.estMs);
          if (res.matchedCount !== undefined) {
            totalMatched = Math.max(totalMatched ?? 0, res.matchedCount);
          }
          stepWarnings.push(...res.warnings);
        }
      });
      const label =
        typeof raw.label === 'string' && raw.label.trim()
          ? raw.label.trim()
          : `Одновременно (${subSteps.length} действ.)`;
      const step: ScenarioParallelStep = {
        type: 'parallel',
        label,
        steps: subSteps,
      };
      return {
        step,
        estMs: maxMs,
        label,
        matchedCount: totalMatched,
        warnings: stepWarnings,
      };
    }

    default:
      errors.push(`Шаг ${indexPath}: неизвестный type="${type}"`);
      return { step: null, estMs: 0, label: type, warnings: stepWarnings };
  }
}

export function parseAndValidateScenarioJson(
  rawText: string,
  modules: SceneModule[],
  selectedId: string | null,
): ScenarioValidationResult {
  const cleaned = extractJsonFromAiText(rawText);
  if (!cleaned) {
    return {
      valid: false,
      script: null,
      errors: ['Вставьте JSON сценария или откройте .json файл с диска.'],
      warnings: [],
      totalEstimatedMs: 0,
      stepPreviews: [],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      valid: false,
      script: null,
      errors: [
        `Ошибка синтаксиса JSON: ${err instanceof Error ? err.message : 'некорректный JSON'}`,
      ],
      warnings: [],
      totalEstimatedMs: 0,
      stepPreviews: [],
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      valid: false,
      script: null,
      errors: ['Корневой элемент сценария должен быть JSON-объектом { ... }.'],
      warnings: [],
      totalEstimatedMs: 0,
      stepPreviews: [],
    };
  }

  const errors: string[] = [];
  const warnings: string[] = [];

  const version = parsed.version !== undefined ? String(parsed.version) : '1.0';
  if (version !== '1.0') {
    warnings.push(`Указана версия "${version}", интерпретируем как 1.0.`);
  }

  const title =
    typeof parsed.title === 'string' && parsed.title.trim()
      ? parsed.title.trim()
      : 'Пользовательский сценарий';
  const id =
    typeof parsed.id === 'string' && parsed.id.trim()
      ? parsed.id.trim()
      : `scenario_${Date.now().toString(36)}`;
  const description = typeof parsed.description === 'string' ? parsed.description.trim() : undefined;
  const author = typeof parsed.author === 'string' ? parsed.author.trim() : undefined;

  let defaults: ScenarioScriptV1['defaults'];
  if (isPlainObject(parsed.defaults)) {
    defaults = {};
    if (VALID_RENDER_MODES.has(parsed.defaults.renderMode as RenderMode)) {
      defaults.renderMode = parsed.defaults.renderMode as RenderMode;
    }
    if (VALID_LUMINAIRES.has(parsed.defaults.luminaireType as SceneLuminaireType)) {
      defaults.luminaireType = parsed.defaults.luminaireType as SceneLuminaireType;
    }
    if (
      parsed.defaults.detailStyle === 'detailed' ||
      parsed.defaults.detailStyle === 'concise'
    ) {
      defaults.detailStyle = parsed.defaults.detailStyle as NarrationDetailStyle;
    }
    if (typeof parsed.defaults.stepGapMs === 'number' && Number.isFinite(parsed.defaults.stepGapMs)) {
      defaults.stepGapMs = clampNum(parsed.defaults.stepGapMs, 0, 0, 5000);
    }
  }

  if (!Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    errors.push('Поле "steps" должно быть непустым массивом шагов.');
    return {
      valid: false,
      script: null,
      errors,
      warnings,
      totalEstimatedMs: 0,
      stepPreviews: [],
    };
  }

  const steps: ScenarioStep[] = [];
  const stepPreviews: ScenarioStepPreviewItem[] = [];
  let totalEstimatedMs = 0;

  parsed.steps.forEach((rawStep, idx) => {
    const res = validateAndEstimateStep(
      rawStep,
      String(idx + 1),
      modules,
      selectedId,
      errors,
      warnings,
    );
    if (res.step) {
      steps.push(res.step);
      stepPreviews.push({
        index: idx + 1,
        type: res.step.type,
        label: res.label,
        estimatedDurationMs: res.estMs,
        targetSummary: res.targetSummary,
        matchedCount: res.matchedCount,
        warnings: res.warnings,
      });
      totalEstimatedMs += res.estMs + (defaults?.stepGapMs ?? 0);
    }
  });

  if (modules.length === 0) {
    warnings.push('На сцене пока нет модулей — шаги с мебелью будут пропущены.');
  }

  const anchors: ScenarioCameraAnchor[] | undefined = Array.isArray(parsed.anchors)
    ? parsed.anchors
        .filter((a): a is Record<string, unknown> => isPlainObject(a) && typeof a.id === 'number')
        .map((a) => ({
          id: Math.max(1, Math.round(Number(a.id))),
          label: typeof a.label === 'string' && a.label.trim() ? a.label.trim() : `Ракурс ${Math.round(Number(a.id))}`,
          lookX: Number.isFinite(Number(a.lookX)) ? Number(a.lookX) : 0,
          lookY: Number.isFinite(Number(a.lookY)) ? Number(a.lookY) : 0.8,
          lookZ: Number.isFinite(Number(a.lookZ)) ? Number(a.lookZ) : 0,
          azimuthDeg: Number.isFinite(Number(a.azimuthDeg)) ? Number(a.azimuthDeg) : 0,
          elevationM: Number.isFinite(Number(a.elevationM)) ? Number(a.elevationM) : 0.4,
          radiusM: Number.isFinite(Number(a.radiusM)) ? Math.max(0.22, Number(a.radiusM)) : 1.5,
          fovDeg: Number.isFinite(Number(a.fovDeg)) ? clampNum(a.fovDeg, 42, 14, 80) : 42,
          rollDeg: Number.isFinite(Number(a.rollDeg)) ? Number(a.rollDeg) : 0,
        }))
    : undefined;

  const valid = errors.length === 0 && steps.length > 0;
  return {
    valid,
    script: valid
      ? {
          version: '1.0',
          id,
          title,
          description,
          author,
          defaults,
          ...(anchors && anchors.length > 0 ? { anchors } : {}),
          steps,
        }
      : null,
    errors,
    warnings: Array.from(new Set(warnings)),
    totalEstimatedMs,
    stepPreviews,
  };
}

export interface ScenarioPromptContext {
  projectName?: string;
  modules?: SceneModule[];
  room?: RoomConfig;
  roomFeatures?: RoomFeature[];
  renderMode?: RenderMode;
  luminaireType?: SceneLuminaireType;
  anchors?: ScenarioCameraAnchor[];
}

function buildProjectGeometryAndAnchorsSummary(context?: ScenarioPromptContext): {
  dimensionsBlock: string;
  anchorsBlock: string;
} {
  const mods = context?.modules?.filter((m) => m.visible) ?? [];
  const lowerCnt = mods.filter((m) => classifyScenarioModuleTier(m) === 'lower').length;
  const upperCnt = mods.filter((m) => classifyScenarioModuleTier(m) === 'upper').length;
  const tallCnt = mods.filter((m) => classifyScenarioModuleTier(m) === 'tall').length;
  const facadeCnt = mods.filter((m) => m.doorCount > 0 || m.drawerCount > 0).length;
  const hasCountertop = mods.some((m) => m.hasCountertop || m.kind === 'countertop-board');

  const lines: string[] = [];
  if (context?.room) {
    const r = context.room;
    lines.push(
      `• Комната: ширина ${(r.width / 1000).toFixed(2)} м (${Math.round(r.width)} мм) × глубина ${(r.depth / 1000).toFixed(2)} м (${Math.round(r.depth)} мм) × высота потолка ${(r.height / 1000).toFixed(2)} м (${Math.round(r.height)} мм).`,
    );
  }

  const feats = context?.roomFeatures ?? [];
  if (feats.length > 0) {
    const featText = feats
      .slice(0, 6)
      .map(
        (f) =>
          `${f.kind === 'window' ? 'окно' : f.kind === 'door' ? 'дверь' : f.name} ${(f.w / 1000).toFixed(2)}×${(f.h / 1000).toFixed(2)} м`,
      )
      .join(', ');
    lines.push(`• Проёмы и архитектура в сцене: ${featText}.`);
  }

  if (mods.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const m of mods) {
      const halfW = m.w * 0.5;
      const halfD = m.d * 0.5;
      const rot = Math.abs(Math.round(m.rotationY) % 180) === 90;
      const spanX = rot ? halfD : halfW;
      const spanZ = rot ? halfW : halfD;
      minX = Math.min(minX, m.x - spanX);
      maxX = Math.max(maxX, m.x + spanX);
      minZ = Math.min(minZ, m.z - spanZ);
      maxZ = Math.max(maxZ, m.z + spanZ);
      minY = Math.min(minY, m.y);
      maxY = Math.max(maxY, m.y + m.h);
    }
    const totalW = Math.max(0, maxX - minX);
    const totalD = Math.max(0, maxZ - minZ);
    const totalH = Math.max(0, maxY - minY);
    lines.push(
      `• Габариты всей мебели в сборе: длина/ширина ${(totalW / 1000).toFixed(2)} м (${Math.round(totalW)} мм), глубина ${(totalD / 1000).toFixed(2)} м (${Math.round(totalD)} мм), высота ${(totalH / 1000).toFixed(2)} м (${Math.round(totalH)} мм).`,
    );
    lines.push(
      `• Состав: ${mods.length} модулей (нижних тумб: ${lowerCnt}, верхних шкафов: ${upperCnt}, пеналов: ${tallCnt}, с фасадами: ${facadeCnt}${hasCountertop ? ', есть столешница' : ''}).`,
    );
  } else {
    lines.push('• Мебель: проект пока без расставленных модулей.');
  }

  const anchors = [...(context?.anchors ?? [])].sort((a, b) => a.id - b.id);
  let anchorsBlock = '';
  if (anchors.length > 0) {
    const anchorLines = anchors.map((a) => {
      const scaleHint =
        a.radiusM <= 0.75 ? 'макро / крупный план детали' : a.radiusM <= 1.65 ? 'средний план' : 'общий план';
      return `  - Ракурс #${a.id} ("${a.label}", ${scaleHint}): lookAt=(${a.lookX.toFixed(2)}, ${a.lookY.toFixed(2)}, ${a.lookZ.toFixed(2)})м, дист=${a.radiusM.toFixed(2)}м, азимут=${a.azimuthDeg.toFixed(0)}°, высотаНадЦелью=${a.elevationM.toFixed(2)}м, FOV=${a.fovDeg.toFixed(0)}°`;
    });
    anchorsBlock = `ОПОРНЫЕ РАКУРСЫ, ВЫБРАННЫЕ АВТОРОМ В 3D-СЦЕНЕ:\n${anchorLines.join('\n')}`;
  }

  return {
    dimensionsBlock: lines.join('\n'),
    anchorsBlock,
  };
}

export function buildScenarioFreeBrainstormPrompt(context?: ScenarioPromptContext): string {
  const { dimensionsBlock, anchorsBlock } = buildProjectGeometryAndAnchorsSummary(context);

  return `Ты — режиссёр-постановщик рекламного и архитектурного кино.
Я хочу снять живой, атмосферный, эмоциональный ролик про мой 3D-проект мебели «${context?.projectName ?? 'Интерьер'}».

РЕАЛЬНЫЕ ГАБАРИТЫ И СЦЕНА ПРОЕКТА:
${dimensionsBlock}
${anchorsBlock ? `\n${anchorsBlock}\n(Обязательно вплети выбранные мной опорные ракурсы #1, #2... в раскадровку — именно эти точки я уже красиво выставил в программе!)\n` : ''}
ПОКА НЕ ПИШИ НИКАКОГО КОДА И JSON! На этом первом шаге у тебя ПОЛНАЯ творческая свобода — никаких технических ограничений.

Придумай сильную, кинематографичную идею и опиши её по сценам живым человеческим языком:
- Настроение и время суток (например: прохладное солнечное утро с колышущейся от ветерка тюлевой занавеской в приоткрытом окне, живые тени на полу и столешнице, или тёплый закат/нуар);
- Атмосфера и жизнь в кадре (лучи света, летающие пылинки в солнце, горячий чай/кофе на столешнице, растения, декор комнаты);
- Работа камеры и оптики (широкие проезды краном, наезды в макро на фактуру дерева, ловля солнечного или бокового блика на фаске 45° и фрезеровке фасада, смена фокуса, лёгкий наклон горизонта);
- Драматургия и переходы (как один план сменяется другим, дикторский текст, звуки, возможно переход от эскиза/рентгена к живому фотореализму или смена декоров).

После того как мы утвердим твою задумку (или если я чуть поправлю её своими словами), я пришлю тебе «Паспорт инструментов» нашей 3D-программы — и ты легко переложишь свой сценарий в точный JSON под наш движок.

А пока — расскажи свою лучшую режиссёрскую концепцию и раскадровку (или сначала спроси мои пожелания по настроению):`;
}

export function buildScenarioAiPrompt(context?: ScenarioPromptContext): string {
  const { dimensionsBlock, anchorsBlock } = buildProjectGeometryAndAnchorsSummary(context);

  const materialsList = MATERIALS.map((m) => `  - "${m.id}": ${m.name} (${m.categoryLabel})`).join('\n');
  const profilesList = FACADE_PROFILES.map((p) => `  - "${p.id}": ${p.name}`).join('\n');
  const luminairesList = LUMINAIRE_PRESETS.map((l) => `  - "${l.id}": ${l.name} — ${l.subtitle}`).join('\n');
  const sfxList = VALID_SCENARIO_SFX.map((s) => `  - "${s.id}": ${s.desc}`).join('\n');

  return `ПАСПОРТ ИНСТРУМЕНТОВ 3D-КИНОДВИЖКА И АДАПТЕР В JSON v1.0.

Если выше в нашем диалоге мы уже обсудили творческий сценарий — переложи КАЖДУЮ его сцену, настроение, движение камеры, свет, живой декор и переходы на реальные команды и параметры этого 3D-движка.
Если ты видишь этот промпт как самостоятельный запрос — используй эти инструменты с полной свободой, без шаблона «сборка с нуля».

РЕАЛЬНЫЕ ГАБАРИТЫ И СЦЕНА ПРОЕКТА «${context?.projectName ?? 'Проект'}»:
${dimensionsBlock}
Опирайся на роли модулей ("lower", "upper", "tall", "all", "with-facades", "countertops") — отсутствующие роли движок пропустит без ошибок.
${
  anchorsBlock
    ? `\n${anchorsBlock}
КАК ИСПОЛЬЗОВАТЬ ОПОРНЫЕ РАКУРСЫ В JSON (ОЧЕНЬ ВАЖНО!):
В шаге "type": "camera" указывай "anchorId": 1 (точное наведение на Ракурс #1!) или сразу пару "anchorId": 1, "endAnchorId": 2 (плавный кино-перелёт от моего Ракурса #1 к моему Ракурсу #2 с интерполяцией зума FOV и точки взгляда!).
Также можно комбинировать "anchorId": 1 + "preset": "orbit", "orbitSweepDeg": 25 чтобы слегка довернуть камеру вокруг моего ракурса!\n`
    : ''
}
КЛЮЧЕВОЕ ПРАВИЛО:
Сцена в начале ролика УЖЕ СОБРАНА! НЕ скрывай всю мебель и НЕ запускай пошаговую сборку, если в сценарии не просят сборку/монтаж.
Комбинируй "blocking": false на длинных камерах ("camera"), движении солнца/света ("set-lighting") и кинопереходах ("transition") с блоками "parallel", чтобы картинка дышала и текла непрерывно!

ВАЖНЫЕ ОГРАНИЧЕНИЯ И ЗАПРЕТЫ ДЛЯ ИИ:
1. НЕ ПРИДУМЫВАЙ СВОИ / СТОРОННИЕ 3D-МОДЕЛИ И ОБЪЕКТЫ! В движке нет произвольной генерации 3D-моделей. Всё, что касается декора, сервировки, зелени, ковров, светильников и окна со шторой, должно вызываться строго через встроенный инструмент "decor" (свойства countertopProps, plant, rug, pendantLamps, windowBreeze).
2. ЗАПРЕЩЕНО СТАВИТЬ ДЕКОР НА ПУТИ ДВИЖЕНИЯ ФАСАДОВ И ЯЩИКОВ! Если в сценарии открываются распашные фасады ("facades-motion" с action: "open" или "wave") или выдвигаются ящики, сервировка на столешнице и комнатные растения не должны мешать движению и не должны загораживать фасады.
3. НЕ ЗАГОРАЖИВАЙ ДЕТАЛИ В КЛЮЧЕВИХ МАКРОКАДРАХ! Если камера делает макро-наезд на фактуру, фаску или ручку ("preset": "macro-texture" или "bevel-glint"), декор на столешнице или вазы не должны перекрывать объект съёмки — держи путь камеры и фокус чистыми.

ФОРМАТ ОТВЕТА: верни ТОЛЬКО валидный JSON-объект (без markdown-текста вокруг и без // комментариев внутри JSON).

КОРНЕВАЯ СТРУКТУРА:
{
  "version": "1.0",
  "id": "unique-kebab-id",
  "title": "Название ролика",
  "description": "Короткое описание идеи",
  "defaults": {
    "renderMode": "realistic",
    "luminaireType": "track-spots",
    "detailStyle": "detailed",
    "stepGapMs": 70
  },
  "steps": [ ... ]
}

СЕЛЕКТОР ЦЕЛИ ("target" / "endTarget"):
{ "role": "all"|"lower"|"upper"|"tall"|"countertops"|"with-facades"|"sink"|"oven"|"wardrobe"|"selected", "order": "left-to-right"|"right-to-left"|"by-number"|"center-out", "index": 0, "slice": { "start": 0, "count": 2 } }

════════════════════════════════════════
АРСЕНАЛ ИНСТРУМЕНТОВ ДВИЖКА ("steps"):
════════════════════════════════════════

1) ЖИВОЙ ДЕКОР КОМНАТЫ И ОКНО С ВЕТРОМ ("decor"):
Движок умеет сам добавить и анимировать в 60 FPS уютные интерьерные элементы (не блокируют сцену при "blocking": false):
{
  "type": "decor",
  "windowBreeze": true,         // приоткрытое окно с тюлевой занавеской, колышущейся на ветру (GPU-шейдер ткани)
  "windowOpenAngleDeg": 28,     // 0..60° угол открытия створки окна (можно менять в ходу ролика!)
  "windStrength": 0.95,         // 0..2.2 сила ветра в занавеске (можно плавно усиливать и утихать!)
  "curtainColor": "#f7f3ea",    // hex-цвет тюля
  "sunbeams": true,             // объёмные полупрозрачные лучи солнца из окна (сами следуют за sunAzimuthDeg / sunElevationDeg!)
  "dustMotes": true,            // летающие пылинки в лучах света
  "countertopProps": true,      // керамический чайник, 2 кружки кофе на дубовом подносе и ваза с эвкалиптом на столешнице
  "steam": true,                // лёгкий поднимающийся пар от горячего кофе
  "plant": true,                // комнатное растение в керамическом кашпо на деревянных ножках
  "rug": true,                  // тканый ковёр с мягкой фаской перед мебелью
  "pendantLamps": true,         // латунные подвесные светильники с тёплым свечением
  "clearAll": false,            // true = убрать весь декор
  "durationMs": 300,
  "blocking": false
}

2) КАМЕРА 3D, МАКРО-ОПТИКА И ЛОВЛЯ БЛИКОВ ("camera"):
{
  "type": "camera",
  "preset": "orbit" | "orbit-360" | "glide" | "dolly" | "crane" | "pendulum" | "focus" | "room-overview" | "close-up" | "macro-texture" | "bevel-glint" | "window-breeze",
  "anchorId": 1,                // (опционально) точный опорный ракурс #1, выбранный автором!
  "endAnchorId": 2,             // (опционально) перелёт из Ракурса #1 в Ракурс #2 за durationMs!
  "target": { "role": "all" },
  "endTarget": { "role": "lower", "order": "right-to-left", "index": 0 },
  "targetProp": "furniture" | "window" | "countertop-props" | "plant" | "rug", // навестись на окно с занавеской, кофе на столешнице, цветок или ковёр!
  "focusYFrac": 0.65,           // 0..1 высота точки фокуса на объекте (0.15=цоколь, 0.55=столешница/ручки, 0.85=верхний карниз)
  "azimuthDeg": -35,
  "endAzimuthDeg": 25,
  "elevationM": 0.55,
  "endElevationM": 0.18,
  "distanceFactor": 1.15,       // 0.2..3.2 (0.28–0.45 = настоящее макро к самой текстуре и фаске!)
  "endDistanceFactor": 0.38,
  "fovDeg": 42,                 // 16..75° (24–28° = кинотелеобъектив для макро/бликов; 52–60° = широкий интерьерный угол!)
  "endFovDeg": 26,
  "rollDeg": 0,                 // -45..45° голландский крен горизонта камеры
  "endRollDeg": -3,
  "orbitSweepDeg": 75,
  "oscillateCycles": 1,
  "handheld": 0.25,             // 0..1 живое операторское дыхание камеры с рук
  "easing": "ease-in-out" | "linear" | "ease-out" | "ease-in",
  "durationMs": 4200,
  "blocking": true
}
Особые макро-пресеты:
- "macro-texture": подлёт вплотную (distanceFactor ~0.35, fovDeg ~25°) чтобы зритель рассмотрел волокна шпона, камень столешницы, тиснение ЛДСП или кофе на подносе.
- "bevel-glint": камера сама вычисляет угол зеркального отражения от активного скользящего света ("rakingAzimuthDeg") и мягко проезжает мимо фаски 45° / фрезеровки фасада — поймает живой световой блик!
- "window-breeze": план из глубины комнаты на приоткрытое окно, лучи света и струящуюся на ветру штору.

3) СВЕТ, СОЛНЦЕ, ТЕНИ И СКОЛЬЗЯЩИЙ БЛИК ("set-lighting"):
Все параметры плавно анимируются в 60 FPS! Ставь "blocking": false чтобы свет менялся во время движения камеры:
{
  "type": "set-lighting",
  "mood": "morning" | "golden-hour" | "studio" | "evening" | "noir", // быстрое настроение (числа ниже перекроют нужные поля)
  "luminaireType": "<luminaireId>",
  "lightIntensity": 1.0,        // 0.1..2.5
  "colorTempK": 4400,           // 2200..7500K общий свет комнаты
  "exposure": 1.08,             // 0.7..1.6
  "envIntensity": 0.65,         // 0..1.5 отражения HDR-среды
  "sunIntensity": 2.4,          // 0..3.8 УСИЛЕННОЕ солнце — яркие блики и чёткие падающие тени от окна и фасадов!
  "sunAzimuthDeg": 245,         // 0..360° направление солнца (плавно крути азимут — тени оживают!)
  "sunElevationDeg": 16,        // 5..85° высота (10..18° = длинные кинематографичные лучи; 60° = высокий день)
  "sunColorTempK": 2700,        // 1800..7500K отдельный цвет солнца! (напр. холодная комната 6000K + тёплое закатное солнце 2500K)
  "rakingIntensity": 2.3,       // 0..4.5 скользящий прожектор для прорисовки рельефа и фасок
  "rakingAzimuthDeg": 58,       // -180..180° — крути угол скользящего света, чтобы блик пробежал по фаскам!
  "rimIntensity": 0.85,         // 0..2.5 контровый свет для отделения контура мебели
  "backlightEnabled": true,     // диодная LED-подсветка шкафов
  "backlightIntensity": 1.65,   // 0.1..2.5
  "backlightColorTempK": 2900,
  "backlightSpread": 1.35,
  "windowLightEnabled": true,
  "windowLightIntensity": 1.5,
  "windowLightTempK": 5800,
  "shadowSoftness": 1.9,        // 1..5 (1.2–1.6 = резкие драматичные тени; 3.5+ = мягкий пасмурный день)
  "shadowsEnabled": true,
  "animate": true,
  "blocking": false,
  "sfx": "light-switch",
  "durationMs": 4500
}

4) КИНОМАТОГРАФИЧНЫЕ ПЕРЕХОДЫ ("transition"):
{
  "type": "transition",
  "effect": "cinema-bars" | "fade-black" | "fade-white" | "flash-glint" | "iris" | "curtain-wipe",
  "fromAlpha": 0,
  "toAlpha": 1,
  "barsRatio": 1,               // для "cinema-bars": 1 = широкие киношные полосы 2.39:1 сверху/снизу (держатся весь фильм, пока не закроешь 0!)
  "durationMs": 900,
  "blocking": true
}
- "flash-glint": мягкая тёплая световая вспышка-блик при склейке планов или при ловле блика на фаске!
- "iris": круговая киношная диафрагма-виньетка; "curtain-wipe": плавное смыкание/размыкание шторок.

5) РАЗНЕСЁННЫЙ ВИД ("explode"), РЕЖИМЫ 3D ("set-render-mode"), ВИДИМОСТЬ ("visibility"):
{ "type": "explode", "target": { "role": "all" }, "factor": 1.0, "distanceMm": 240, "collapseAtEnd": true, "holdMs": 900, "durationMs": 3200, "sfx": "part-slide" }
{ "type": "set-render-mode", "mode": "wireframe"|"sketch"|"hidden-line"|"color"|"color-contours"|"textured"|"translucent"|"realistic", "durationMs": 800 }
{ "type": "visibility", "target": { "role": "with-facades" }, "visible": false, "stages": ["facade","handles"], "staggerMs": 95, "durationMs": 900 }

6) ФАСАДЫ, МАТЕРИАЛЫ, СБОРКА, ТИТРЫ, ЗВУКИ, ПАРАЛЛЕЛЬНОСТЬ:
{ "type": "facades-motion", "target": { "role": "with-facades", "order": "left-to-right" }, "action": "wave"|"open"|"close", "angleDeg": 68, "drawerPullMm": 280, "staggerMs": 130, "durationMs": 3200 }
{ "type": "set-material", "target": { "role": "lower" }, "slot": "body"|"front"|"top", "materialId": "<materialId>", "sfx": "decor-swap", "durationMs": 1000 }
{ "type": "set-facade-profile", "target": { "role": "with-facades" }, "frontStyle": "flat"|"profile-classic", "frontProfileId": "<profileId>", "sfx": "decor-swap", "durationMs": 1000 }
{ "type": "assemble", "target": { "role": "lower" }, "mode": "part-by-part"|"tier-cascade"|"instant", "withFasteners": true, "withWallRail": false, "withPlinth": false, "stages": ["carcass","back"], "stepDurationMs": 3200 }
{ "type": "cue", "title": "Заголовок", "phrase": "Реплика диктора", "concisePhrase": "Кратко", "category": "camera"|"material"|"module"|"room"|"move"|"dimension"|"drawing"|"section", "speak": true, "waitForSpeech": false, "durationMs": 500 }
{ "type": "sfx", "sound": "<sfxId>", "count": 1, "staggerMs": 140, "durationMs": 220 }
{ "type": "wait", "durationMs": 900 }
{ "type": "parallel", "label": "Связка", "steps": [ ... ] }

СПРАВОЧНИК МАТЕРИАЛОВ ("materialId"):
${materialsList}

СПРАВОЧНИК ФРЕЗЕРОВОК ("frontProfileId"):
${profilesList}

СПРАВОЧНИК СВЕТА ("luminaireType"):
${luminairesList}

СПРАВОЧНИК ЗВУКОВ ("sfx"):
${sfxList}

Теперь адаптируй наш замысел (или создай новый по моему описанию) и выведи ТОЛЬКО готовый JSON v1.0:`;
}

export const STARTER_SCENARIO_TEMPLATES: ScenarioScriptV1[] = [
  {
    version: '1.0',
    id: 'living-morning-breeze',
    title: 'Живое утро: окно с ветром, блики на фасках и макро',
    description:
      'Киношная 2.39:1 сцена: приоткрытое окно с колышущейся от ветра тюлевой шторой, солнечные лучи и пылинки, сервировка кофе с паром на столешнице, макро-наезд на текстуру и скользящий блик вдоль фасок 45°.',
    defaults: {
      renderMode: 'realistic',
      luminaireType: 'track-spots',
      detailStyle: 'detailed',
      stepGapMs: 60,
    },
    steps: [
      {
        type: 'decor',
        windowBreeze: true,
        windowOpenAngleDeg: 32,
        windStrength: 1.05,
        curtainColor: '#faf6ee',
        sunbeams: true,
        dustMotes: true,
        countertopProps: true,
        steam: true,
        plant: true,
        rug: true,
        pendantLamps: true,
        durationMs: 120,
        blocking: false,
      },
      {
        type: 'parallel',
        label: 'Широкий экран + утренние лучи из окна',
        steps: [
          { type: 'transition', effect: 'cinema-bars', barsRatio: 0.92, durationMs: 700, blocking: false },
          { type: 'transition', effect: 'fade-black', fromAlpha: 1, toAlpha: 0, durationMs: 1100 },
          {
            type: 'set-lighting',
            mood: 'morning',
            sunIntensity: 2.5,
            sunAzimuthDeg: 242,
            sunElevationDeg: 18,
            sunColorTempK: 3900,
            rakingIntensity: 1.35,
            rakingAzimuthDeg: -68,
            rimIntensity: 0.72,
            shadowSoftness: 1.9,
            sfx: false,
            durationMs: 500,
          },
          {
            type: 'camera',
            preset: 'window-breeze',
            distanceFactor: 1.02,
            endDistanceFactor: 0.88,
            elevationM: 0.08,
            endElevationM: 0.14,
            fovDeg: 36,
            endFovDeg: 32,
            handheld: 0.22,
            easing: 'ease-out',
            durationMs: 3800,
          },
          {
            type: 'cue',
            title: 'Свежее утро в интерьере',
            phrase: 'Сквозь приоткрытое окно ветер колышет лёгкий тюль, а утреннее солнце ложится живыми тенями на мебель.',
            concisePhrase: 'Утренний свет и бриз из окна.',
            category: 'room',
            speak: true,
            durationMs: 1000,
          },
        ],
      },
      {
        type: 'parallel',
        label: 'Плавный пролёт вдоль столешницы к горячему кофе',
        steps: [
          {
            type: 'camera',
            preset: 'dolly',
            targetProp: 'countertop-props',
            azimuthDeg: -38,
            endAzimuthDeg: 22,
            elevationM: 0.18,
            endElevationM: 0.11,
            distanceFactor: 0.95,
            endDistanceFactor: 0.48,
            fovDeg: 34,
            endFovDeg: 26,
            handheld: 0.18,
            easing: 'ease-in-out',
            durationMs: 4200,
          },
          {
            type: 'set-lighting',
            sunAzimuthDeg: 262,
            sunElevationDeg: 14,
            sunColorTempK: 3200,
            rakingAzimuthDeg: 45,
            rakingIntensity: 1.9,
            sfx: false,
            durationMs: 4200,
            blocking: false,
          },
          {
            type: 'cue',
            title: 'Атмосфера живой кухни',
            phrase: 'Переводим фокус на детали: тёплый аромат утреннего кофе, керамика и живая текстура столешницы.',
            concisePhrase: 'Детали и сервировка.',
            category: 'camera',
            speak: true,
            durationMs: 1100,
          },
        ],
      },
      {
        type: 'transition',
        effect: 'flash-glint',
        toAlpha: 0.55,
        durationMs: 550,
        blocking: false,
      },
      {
        type: 'parallel',
        label: 'Макро на фактуру и скользящий блик на фасках',
        steps: [
          {
            type: 'cue',
            title: 'Игра бликов на фасках 45°',
            phrase: 'Боковой луч скользит по кромкам и фрезеровке — ловим чистый зеркальный блик на каждой фаске.',
            concisePhrase: 'Блик на фасках и макро.',
            category: 'material',
            speak: true,
            durationMs: 800,
          },
          {
            type: 'set-lighting',
            mood: 'golden-hour',
            sunIntensity: 2.8,
            sunAzimuthDeg: 280,
            sunElevationDeg: 13,
            sunColorTempK: 2600,
            rakingIntensity: 2.8,
            rakingAzimuthDeg: -58,
            rimIntensity: 0.95,
            exposure: 1.1,
            durationMs: 4200,
            blocking: false,
          },
          {
            type: 'camera',
            preset: 'bevel-glint',
            target: { role: 'with-facades', order: 'center-out', index: 0 },
            focusYFrac: 0.62,
            azimuthDeg: -42,
            endAzimuthDeg: 34,
            elevationM: 0.14,
            endElevationM: 0.04,
            distanceFactor: 0.52,
            endDistanceFactor: 0.36,
            fovDeg: 28,
            endFovDeg: 24,
            rollDeg: -1.5,
            endRollDeg: 1.5,
            easing: 'ease-in-out',
            durationMs: 4200,
          },
        ],
      },
      {
        type: 'parallel',
        label: 'Волна фасадов и вечерняя LED-галерея',
        steps: [
          {
            type: 'decor',
            windStrength: 0.45,
            windowOpenAngleDeg: 14,
            durationMs: 300,
            blocking: false,
          },
          {
            type: 'set-lighting',
            mood: 'evening',
            backlightEnabled: true,
            backlightIntensity: 1.9,
            backlightColorTempK: 2850,
            rakingIntensity: 1.1,
            rakingAzimuthDeg: 68,
            durationMs: 3600,
            blocking: false,
          },
          {
            type: 'camera',
            preset: 'orbit',
            target: { role: 'all' },
            azimuthDeg: -26,
            orbitSweepDeg: 64,
            elevationM: 0.38,
            endElevationM: 0.72,
            distanceFactor: 0.88,
            endDistanceFactor: 1.2,
            fovDeg: 38,
            endFovDeg: 44,
            rollDeg: 0,
            endRollDeg: 0,
            durationMs: 4200,
            blocking: false,
          },
          {
            type: 'facades-motion',
            target: { role: 'with-facades', order: 'left-to-right' },
            action: 'wave',
            angleDeg: 64,
            drawerPullMm: 270,
            staggerMs: 120,
            durationMs: 3600,
          },
          {
            type: 'cue',
            title: 'Вечерний уют и подсветка',
            phrase: 'К вечеру приглушаем день: включаются подвесы, тёплый контур LED и плавно открываются фасады.',
            concisePhrase: 'Вечерний свет и фасады.',
            category: 'camera',
            speak: true,
            durationMs: 900,
          },
        ],
      },
      {
        type: 'parallel',
        label: 'Киношный финал и закрытие диафрагмы',
        steps: [
          { type: 'wait', durationMs: 650 },
          { type: 'transition', effect: 'iris', fromAlpha: 0, toAlpha: 1, durationMs: 1200 },
        ],
      },
    ],
  },
  {
    version: '1.0',
    id: 'cinema-flyby-lightshow',
    title: 'Кино-тур и живой свет (без сборки)',
    description:
      'Полноценная киносъёмка уже собранного проекта: кран-спуск, непрерывный проезд-панорама вдоль гарнитура, игра утреннего и закатного солнца, волна фасадов, крупный план со скользящим светом и вечерняя LED-галерея.',
    defaults: {
      renderMode: 'realistic',
      luminaireType: 'studio-softbox',
      detailStyle: 'detailed',
      stepGapMs: 80,
    },
    steps: [
      {
        type: 'parallel',
        label: 'Кран-спуск из темноты + рассветное солнце',
        steps: [
          { type: 'fade', fromAlpha: 1, toAlpha: 0, durationMs: 1100 },
          {
            type: 'set-lighting',
            luminaireType: 'studio-softbox',
            sunIntensity: 1.35,
            sunAzimuthDeg: 55,
            sunElevationDeg: 22,
            colorTempK: 4800,
            exposure: 1.08,
            windowLightEnabled: true,
            windowLightIntensity: 1.25,
            backlightEnabled: false,
            sfx: false,
            durationMs: 300,
          },
          {
            type: 'camera',
            preset: 'crane',
            target: { role: 'all' },
            azimuthDeg: -42,
            endAzimuthDeg: -18,
            elevationM: 1.85,
            endElevationM: 0.42,
            distanceFactor: 1.25,
            endDistanceFactor: 0.98,
            easing: 'ease-out',
            durationMs: 3200,
          },
          {
            type: 'cue',
            title: 'Архитектурный кино-обзор',
            phrase: 'Оценим геометрию проекта в живом свете — от утренних лучей до вечерней подсветки.',
            concisePhrase: 'Кино-тур по готовому проекту.',
            category: 'camera',
            speak: true,
            durationMs: 900,
          },
        ],
      },
      {
        type: 'camera',
        preset: 'glide',
        target: { role: 'lower', order: 'left-to-right', index: 0 },
        endTarget: { role: 'lower', order: 'right-to-left', index: 0 },
        azimuthDeg: -16,
        endAzimuthDeg: 22,
        elevationM: 0.28,
        endElevationM: 0.34,
        distanceFactor: 0.85,
        endDistanceFactor: 0.88,
        easing: 'ease-in-out',
        durationMs: 6500,
        blocking: false,
      },
      {
        type: 'set-lighting',
        sunAzimuthDeg: 250,
        sunElevationDeg: 14,
        colorTempK: 3400,
        sunIntensity: 1.55,
        shadowSoftness: 2.6,
        sfx: false,
        durationMs: 6500,
        blocking: false,
      },
      {
        type: 'cue',
        title: 'Проезд и движение солнца',
        phrase: 'Камера плавно скользит вдоль рабочей зоны, пока тени удлиняются в тёплом закатном солнце.',
        concisePhrase: 'Панорамный проезд в лучах заката.',
        category: 'camera',
        speak: true,
        durationMs: 2600,
      },
      {
        type: 'facades-motion',
        target: { role: 'with-facades', order: 'left-to-right' },
        action: 'wave',
        angleDeg: 66,
        drawerPullMm: 290,
        staggerMs: 120,
        durationMs: 3800,
      },
      {
        type: 'parallel',
        label: 'Наезд на рельеф фасада в скользящем свете',
        steps: [
          {
            type: 'cue',
            title: 'Скользящий свет и текстуры',
            phrase: 'Переключаемся на боковой скользящий свет — под таким углом читается каждая грань и фактура.',
            concisePhrase: 'Скользящий свет на деталях.',
            category: 'material',
            speak: true,
            durationMs: 500,
          },
          {
            type: 'set-lighting',
            luminaireType: 'grazing-raking',
            colorTempK: 4100,
            sunIntensity: 0.45,
            exposure: 1.05,
            durationMs: 1600,
          },
          {
            type: 'camera',
            preset: 'dolly',
            target: { role: 'with-facades', order: 'center-out', index: 0 },
            azimuthDeg: -38,
            endAzimuthDeg: -24,
            elevationM: 0.14,
            endElevationM: 0.08,
            distanceFactor: 1.08,
            endDistanceFactor: 0.62,
            easing: 'ease-in-out',
            durationMs: 3200,
          },
        ],
      },
      {
        type: 'parallel',
        label: 'Вечерняя LED-галерея и отлёт по дуге',
        steps: [
          {
            type: 'cue',
            title: 'Вечерняя сцена',
            phrase: 'Приглушаем общий свет и включаем тёплую контурную LED-подсветку рабочей зоны.',
            concisePhrase: 'Вечерний свет и LED-контур.',
            category: 'camera',
            speak: true,
            durationMs: 600,
          },
          {
            type: 'set-lighting',
            luminaireType: 'evening-gallery',
            lightIntensity: 0.65,
            sunIntensity: 0.15,
            windowLightEnabled: false,
            envIntensity: 0.35,
            backlightEnabled: true,
            backlightIntensity: 1.85,
            backlightColorTempK: 2900,
            backlightSpread: 1.35,
            exposure: 1.12,
            durationMs: 2400,
          },
          {
            type: 'camera',
            preset: 'orbit',
            target: { role: 'all' },
            azimuthDeg: -26,
            orbitSweepDeg: 68,
            elevationM: 0.32,
            endElevationM: 0.65,
            distanceFactor: 0.85,
            endDistanceFactor: 1.18,
            easing: 'ease-in-out',
            durationMs: 4200,
          },
        ],
      },
      { type: 'fade', fromAlpha: 0, toAlpha: 1, durationMs: 1200 },
    ],
  },
  {
    version: '1.0',
    id: 'xray-exploded-cad',
    title: 'X-Ray + Разнесённый вид (CAD)',
    description:
      'Инженерная презентация конструкции: от карандашного эскиза к рентгену, CAD-разлёту деталей и осмотру внутреннего наполнения без фасадов.',
    defaults: {
      renderMode: 'sketch',
      luminaireType: 'track-spots',
      detailStyle: 'detailed',
      stepGapMs: 80,
    },
    steps: [
      {
        type: 'camera',
        preset: 'orbit',
        target: { role: 'all' },
        azimuthDeg: -38,
        orbitSweepDeg: 85,
        elevationM: 0.82,
        endElevationM: 0.42,
        distanceFactor: 1.15,
        endDistanceFactor: 0.96,
        easing: 'linear',
        durationMs: 7500,
        blocking: false,
      },
      {
        type: 'parallel',
        label: 'Архитектурный эскиз',
        steps: [
          { type: 'set-render-mode', mode: 'sketch', durationMs: 400 },
          {
            type: 'cue',
            title: 'Линии проекта',
            phrase: 'Начинаем с эскизного чертежа: читаются точные габариты и пропорции каждого модуля.',
            concisePhrase: 'Режим эскиза.',
            category: 'drawing',
            speak: true,
            durationMs: 2600,
          },
        ],
      },
      {
        type: 'parallel',
        label: 'Рентген и разнесённый вид деталей',
        steps: [
          { type: 'set-render-mode', mode: 'translucent', durationMs: 600 },
          {
            type: 'cue',
            title: 'Разнесённый вид (CAD)',
            phrase: 'Включаем полупрозрачный рентген и разносим конструктивные детали, чтобы показать узлы стыковки.',
            concisePhrase: 'Разнесённый вид узлов.',
            category: 'section',
            speak: true,
            durationMs: 500,
          },
          {
            type: 'explode',
            target: { role: 'all' },
            factor: 1.05,
            distanceMm: 230,
            collapseAtEnd: true,
            holdMs: 950,
            durationMs: 3600,
            sfx: 'part-slide',
          },
        ],
      },
      {
        type: 'parallel',
        label: 'Осмотр наполнения без фасадов',
        steps: [
          { type: 'set-render-mode', mode: 'color-contours', durationMs: 500 },
          {
            type: 'visibility',
            target: { role: 'with-facades', order: 'left-to-right' },
            visible: false,
            stages: ['facade', 'handles'],
            staggerMs: 110,
            durationMs: 1100,
          },
          {
            type: 'cue',
            title: 'Внутренняя эргономика',
            phrase: 'Скрываем фасады по каскаду — внутри видны полки, стяжки и организация пространства.',
            concisePhrase: 'Скрытие фасадов — обзор полок.',
            category: 'module',
            speak: true,
            durationMs: 900,
          },
        ],
      },
      {
        type: 'camera',
        preset: 'glide',
        target: { role: 'all', order: 'left-to-right', index: 0 },
        endTarget: { role: 'all', order: 'right-to-left', index: 0 },
        azimuthDeg: -14,
        endAzimuthDeg: 18,
        elevationM: 0.45,
        distanceFactor: 0.9,
        durationMs: 2800,
      },
      {
        type: 'parallel',
        label: 'Финишный фотореализм и возврат фасадов',
        steps: [
          {
            type: 'visibility',
            target: { role: 'with-facades', order: 'right-to-left' },
            visible: true,
            stages: ['facade', 'handles'],
            staggerMs: 90,
            durationMs: 900,
          },
          { type: 'set-render-mode', mode: 'realistic', durationMs: 600 },
          {
            type: 'set-lighting',
            luminaireType: 'track-spots',
            backlightEnabled: true,
            backlightIntensity: 1.35,
            durationMs: 1400,
          },
          {
            type: 'cue',
            title: 'Готовый облик',
            phrase: 'Возвращаем фасады и переходим в фотореализм с трековым светом.',
            concisePhrase: 'Возврат в фотореализм.',
            category: 'camera',
            speak: true,
            durationMs: 900,
          },
          {
            type: 'camera',
            preset: 'pendulum',
            target: { role: 'all' },
            azimuthDeg: 0,
            orbitSweepDeg: 32,
            oscillateCycles: 1,
            elevationM: 0.55,
            distanceFactor: 1.05,
            durationMs: 2800,
          },
        ],
      },
    ],
  },
  {
    version: '1.0',
    id: 'facades-lighting-express',
    title: 'Шоурум фасадов и света (25 сек)',
    description:
      'Быстрая презентация уже собранного проекта: смена фрезеровок, световых сценариев и открывание фасадов.',
    defaults: {
      renderMode: 'realistic',
      luminaireType: 'track-spots',
      detailStyle: 'concise',
      stepGapMs: 100,
    },
    steps: [
      {
        type: 'parallel',
        label: 'Вступление и облёт',
        steps: [
          {
            type: 'cue',
            title: 'Обзор фасадов',
            phrase: 'Сравним варианты фрезеровки и освещения прямо на готовом проекте.',
            concisePhrase: 'Сравнение фрезеровок и света.',
            category: 'material',
            speak: true,
            durationMs: 600,
          },
          { type: 'camera', preset: 'pendulum', azimuthDeg: -22, orbitSweepDeg: 40, durationMs: 2400 },
        ],
      },
      {
        type: 'parallel',
        label: 'Профиль Fiesta + скользящий свет',
        steps: [
          { type: 'set-facade-profile', target: { role: 'with-facades' }, frontStyle: 'profile-classic', frontProfileId: 'fiesta-classic', durationMs: 1400 },
          { type: 'set-lighting', luminaireType: 'grazing-raking', colorTempK: 3800, durationMs: 1400 },
          { type: 'camera', preset: 'close-up', target: { role: 'with-facades', index: 0 }, azimuthDeg: -35, distanceFactor: 0.85, durationMs: 1400 },
        ],
      },
      {
        type: 'parallel',
        label: 'Профиль Прованс',
        steps: [
          { type: 'set-facade-profile', target: { role: 'with-facades' }, frontStyle: 'profile-classic', frontProfileId: 'provence', durationMs: 1400 },
          { type: 'set-material', target: { role: 'with-facades' }, slot: 'front', materialId: 'mdf-sage', durationMs: 1400 },
        ],
      },
      {
        type: 'parallel',
        label: 'Профиль Модерн линии + вечерний свет',
        steps: [
          { type: 'set-facade-profile', target: { role: 'with-facades' }, frontStyle: 'profile-classic', frontProfileId: 'modern-line', durationMs: 1500 },
          { type: 'set-material', target: { role: 'with-facades' }, slot: 'front', materialId: 'mdf-fiesta-teal', durationMs: 1500 },
          { type: 'set-lighting', luminaireType: 'evening-gallery', colorTempK: 3200, backlightEnabled: true, backlightIntensity: 1.75, durationMs: 1500 },
        ],
      },
      {
        type: 'parallel',
        label: 'Открывание фасадов',
        steps: [
          { type: 'set-lighting', luminaireType: 'studio-softbox', colorTempK: 4500, durationMs: 700 },
          { type: 'camera', preset: 'room-overview', azimuthDeg: -18, durationMs: 1200 },
          { type: 'facades-motion', target: { role: 'with-facades', order: 'left-to-right' }, action: 'wave', angleDeg: 68, durationMs: 3200 },
        ],
      },
      {
        type: 'fade',
        fromAlpha: 0,
        toAlpha: 1,
        durationMs: 1200,
      },
    ],
  },
  {
    version: '1.0',
    id: 'kitchen-pro-showroom',
    title: 'Кухня PRO: сборка с нуля + шоурум',
    description:
      'Универсальная сборка по ярусам (пеналы, верх, низ), монтаж цоколя, проверка фасадов, фотореализм, свет шоурума и 3 смены декора.',
    defaults: {
      renderMode: 'textured',
      luminaireType: 'track-spots',
      detailStyle: 'detailed',
      stepGapMs: 120,
    },
    steps: [
      { type: 'visibility', target: { role: 'all' }, visible: false, durationMs: 120 },
      {
        type: 'parallel',
        label: 'Вступление и общий план',
        steps: [
          {
            type: 'cue',
            title: 'Старт презентации',
            phrase: 'Начинаем автоматическую сборку и шоурум-презентацию мебельного проекта.',
            concisePhrase: 'Запуск сборки проекта.',
            category: 'room',
            speak: true,
            durationMs: 900,
          },
          {
            type: 'camera',
            preset: 'room-overview',
            azimuthDeg: -26,
            elevationM: 0.75,
            distanceFactor: 1.05,
            durationMs: 1200,
          },
        ],
      },
      {
        type: 'cue',
        title: 'Пеналы и высокие шкафы',
        phrase: 'Устанавливаем высокие колонны и пеналы на центр сцены, стягиваем корпуса конфирматами.',
        concisePhrase: 'Сборка высоких модулей.',
        category: 'module',
        speak: true,
        durationMs: 300,
      },
      {
        type: 'assemble',
        target: { role: 'tall', order: 'left-to-right' },
        mode: 'part-by-part',
        withFasteners: true,
        stages: ['carcass', 'back'],
        stepDurationMs: 3400,
      },
      {
        type: 'cue',
        title: 'Верхний ярус и шина',
        phrase: 'Крепим настенную монтажную шину, собираем навесные шкафы и подвешиваем их по уровню.',
        concisePhrase: 'Монтаж верхних шкафов.',
        category: 'module',
        speak: true,
        durationMs: 300,
      },
      {
        type: 'assemble',
        target: { role: 'upper', order: 'left-to-right' },
        mode: 'part-by-part',
        withFasteners: true,
        withWallRail: true,
        stages: ['carcass', 'back'],
        stepDurationMs: 3200,
      },
      {
        type: 'cue',
        title: 'Нижние тумбы и опоры',
        phrase: 'Собираем нижний ряд корпусов, прикручиваем кухонные опоры и выставляем тумбы вдоль стены.',
        concisePhrase: 'Сборка нижнего яруса.',
        category: 'module',
        speak: true,
        durationMs: 300,
      },
      {
        type: 'assemble',
        target: { role: 'lower', order: 'left-to-right' },
        mode: 'part-by-part',
        withFasteners: true,
        stages: ['carcass', 'back'],
        stepDurationMs: 3200,
      },
      {
        type: 'parallel',
        label: 'Столешница и выпилы',
        steps: [
          {
            type: 'cue',
            title: 'Столешница 38 мм',
            phrase: 'Устанавливаем столешницу, мойку и технику на нижний ряд тумб.',
            concisePhrase: 'Столешница и техника.',
            category: 'module',
            speak: true,
            durationMs: 400,
          },
          {
            type: 'assemble',
            target: { role: 'countertops', order: 'left-to-right' },
            mode: 'tier-cascade',
            stages: ['countertop'],
            stepDurationMs: 1800,
            staggerMs: 180,
          },
        ],
      },
      {
        type: 'parallel',
        label: 'Каскад полок и фасадов',
        steps: [
          {
            type: 'cue',
            title: 'Полки и наполнение',
            phrase: 'Полки плавно заезжают внутрь корпусов, после чего навешиваются фасады и ставятся ручки.',
            concisePhrase: 'Полки, фасады и ручки.',
            category: 'module',
            speak: true,
            durationMs: 400,
          },
          {
            type: 'camera',
            preset: 'room-overview',
            azimuthDeg: -14,
            elevationM: 0.52,
            distanceFactor: 1.0,
            durationMs: 1400,
          },
        ],
      },
      {
        type: 'assemble',
        target: { role: 'all', order: 'left-to-right' },
        mode: 'tier-cascade',
        stages: ['interior', 'facade', 'handles'],
        withPlinth: true,
        stepDurationMs: 2200,
        staggerMs: 160,
      },
      {
        type: 'parallel',
        label: 'Проверка фурнитуры',
        steps: [
          {
            type: 'cue',
            title: 'Волна фасадов и ящиков',
            phrase: 'Проверяем плавность хода петель с доводчиком и выдвижных ящиков.',
            concisePhrase: 'Тест фасадов и ящиков.',
            category: 'module',
            speak: true,
            durationMs: 400,
          },
          {
            type: 'facades-motion',
            target: { role: 'with-facades', order: 'left-to-right' },
            action: 'wave',
            angleDeg: 64,
            drawerPullMm: 270,
            durationMs: 3400,
          },
        ],
      },
      {
        type: 'parallel',
        label: 'Фотореализм и крупный план',
        steps: [
          { type: 'set-render-mode', mode: 'realistic', durationMs: 600 },
          {
            type: 'cue',
            title: 'Крупный план в фотореализме',
            phrase: 'Переходим в фотореализм — оцениваем зазоры, блики на гранях и глубину фрезеровки.',
            concisePhrase: 'Фотореализм и зазоры.',
            category: 'camera',
            speak: true,
            durationMs: 400,
          },
          {
            type: 'camera',
            preset: 'close-up',
            target: { role: 'with-facades', order: 'center-out', index: 0 },
            azimuthDeg: -38,
            elevationM: 0.16,
            distanceFactor: 0.85,
            durationMs: 2600,
          },
        ],
      },
      {
        type: 'cue',
        title: 'Сценарии освещения',
        phrase: 'Сравниваем скользящий свет, студийный софтбокс и вечернюю LED-подсветку.',
        concisePhrase: 'Сценарии освещения.',
        category: 'camera',
        speak: true,
        durationMs: 300,
      },
      {
        type: 'parallel',
        label: 'Скользящий боковой свет',
        steps: [
          { type: 'set-lighting', luminaireType: 'grazing-raking', colorTempK: 4200, durationMs: 1400 },
          { type: 'camera', preset: 'orbit', azimuthDeg: 28, orbitSweepDeg: -36, distanceFactor: 1.0, durationMs: 1400 },
        ],
      },
      {
        type: 'parallel',
        label: 'Вечерняя галерея с LED',
        steps: [
          { type: 'set-lighting', luminaireType: 'evening-gallery', colorTempK: 3200, backlightEnabled: true, durationMs: 1600 },
          { type: 'camera', preset: 'orbit', azimuthDeg: -12, orbitSweepDeg: 34, distanceFactor: 1.0, durationMs: 1600 },
        ],
      },
      {
        type: 'set-lighting',
        luminaireType: 'studio-softbox',
        colorTempK: 4800,
        durationMs: 1000,
      },
      {
        type: 'cue',
        title: 'Подбор декоров',
        phrase: 'Примеряем три сочетания фактур дерева, матовой эмали и столешниц.',
        concisePhrase: 'Варианты декоров.',
        category: 'material',
        speak: true,
        durationMs: 300,
      },
      {
        type: 'parallel',
        label: 'Декор 1: Галифакс и Шалфей',
        steps: [
          { type: 'set-material', target: { role: 'upper' }, slot: 'front', materialId: 'ldsp-egger-halifax', durationMs: 1300 },
          { type: 'set-material', target: { role: 'lower' }, slot: 'front', materialId: 'mdf-sage', durationMs: 1300 },
          { type: 'set-material', target: { role: 'countertops' }, slot: 'top', materialId: 'top-marble', durationMs: 1300 },
        ],
      },
      {
        type: 'parallel',
        label: 'Декор 2: Слоновая кость и Фьорд',
        steps: [
          { type: 'set-material', target: { role: 'upper' }, slot: 'front', materialId: 'mdf-ivory-gloss', durationMs: 1300 },
          { type: 'set-material', target: { role: 'lower' }, slot: 'front', materialId: 'mdf-fjord', durationMs: 1300 },
          { type: 'set-material', target: { role: 'countertops' }, slot: 'top', materialId: 'top-oak-wotan', durationMs: 1300 },
        ],
      },
      {
        type: 'parallel',
        label: 'Декор 3: Орех и Графит',
        steps: [
          { type: 'set-material', target: { role: 'upper' }, slot: 'front', materialId: 'ldsp-walnut', durationMs: 1300 },
          { type: 'set-material', target: { role: 'lower' }, slot: 'front', materialId: 'ldsp-graphite', durationMs: 1300 },
          { type: 'set-material', target: { role: 'countertops' }, slot: 'top', materialId: 'top-concrete', durationMs: 1300 },
        ],
      },
      {
        type: 'parallel',
        label: 'Финальный отъезд и затемнение',
        steps: [
          {
            type: 'cue',
            title: 'Финал',
            phrase: 'Проект готов к согласованию с заказчиком и передаче в производство.',
            concisePhrase: 'Проект готов.',
            category: 'camera',
            speak: false,
            durationMs: 1500,
          },
          { type: 'camera', preset: 'room-overview', azimuthDeg: 24, elevationM: 0.6, distanceFactor: 1.25, durationMs: 1700 },
          { type: 'fade', fromAlpha: 0, toAlpha: 1, durationMs: 1700 },
        ],
      },
    ],
  },
];
