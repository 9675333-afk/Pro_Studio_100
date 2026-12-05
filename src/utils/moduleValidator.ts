import { isSingleBoardKind } from '../data/constructionRules';
import { FACADE_PROFILE_MAP } from '../data/facadeProfiles';
import { MATERIAL_MAP } from '../data/materials';
import { SceneModule } from '../types/furniture';

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  severity: ValidationSeverity;
  field: string;
  message: string;
}

export interface ValidationReport {
  valid: boolean;
  issues: ValidationIssue[];
}

export function validateModuleConfig(mod: SceneModule): ValidationReport {
  const issues: ValidationIssue[] = [];

  const isBoard = isSingleBoardKind(mod.kind);
  const minW = isBoard ? 50 : 120;
  const minH = isBoard ? 16 : 120;
  const minD = isBoard ? 50 : 120;

  if (!Number.isFinite(mod.w) || mod.w < minW || mod.w > 4000) {
    issues.push({
      severity: 'error',
      field: 'w',
      message: `Ширина (${mod.w} мм) вне допустимого диапазона ${minW}–4000 мм`,
    });
  }
  if (!Number.isFinite(mod.h) || mod.h < minH || mod.h > 3500) {
    issues.push({
      severity: 'error',
      field: 'h',
      message: `Высота (${mod.h} мм) вне допустимого диапазона ${minH}–3500 мм`,
    });
  }
  if (!Number.isFinite(mod.d) || mod.d < minD || mod.d > 1500) {
    issues.push({
      severity: 'error',
      field: 'd',
      message: `Глубина (${mod.d} мм) вне допустимого диапазона ${minD}–1500 мм`,
    });
  }

  const th = Number.isFinite(mod.thickness) ? mod.thickness : 16;
  if (th < 8 || th > 50) {
    issues.push({
      severity: 'error',
      field: 'thickness',
      message: `Толщина плиты (${th} мм) должна быть от 8 до 50 мм`,
    });
  }

  if (!isBoard) {
    if (mod.w - th * 2 < 40) {
      issues.push({
        severity: 'error',
        field: 'w',
        message: 'Внутренний просвет по ширине меньше 40 мм при текущей толщине стенок',
      });
    }
    if (mod.h - th * 2 < 40) {
      issues.push({
        severity: 'error',
        field: 'h',
        message: 'Внутренний просвет по высоте меньше 40 мм при текущей толщине плит',
      });
    }
    if (mod.d - th < 40) {
      issues.push({
        severity: 'error',
        field: 'd',
        message: 'Внутренняя глубина корпуса меньше 40 мм',
      });
    }
  } else {
    if (mod.doorCount > 0 || mod.drawerCount > 0 || mod.hasSink || mod.hasOven) {
      issues.push({
        severity: 'warning',
        field: 'kind',
        message: 'Для одиночной детали двери, ящики и встроенная техника не применяются',
      });
    }
  }

  if (mod.hasSink && mod.hasOven) {
    issues.push({
      severity: 'error',
      field: 'hasSink',
      message: 'В одном модуле нельзя одновременно разместить мойку и духовку',
    });
  }

  if (mod.hasSink && !mod.hasCountertop && mod.kind.startsWith('base')) {
    issues.push({
      severity: 'warning',
      field: 'hasCountertop',
      message: 'Модуль с мойкой обычно комплектуется столешницей для врезки',
    });
  }

  if (mod.drawerCount > 0 && mod.h < mod.drawerCount * 110 + (mod.hasPlinth ? 100 : 0)) {
    issues.push({
      severity: 'warning',
      field: 'drawerCount',
      message: `Для ${mod.drawerCount} ящиков высота ${mod.h} мм может быть недостаточной`,
    });
  }

  if (mod.doorCount > 0 && mod.w / mod.doorCount < 150) {
    issues.push({
      severity: 'warning',
      field: 'doorCount',
      message: `Ширина створки (${Math.round(mod.w / mod.doorCount)} мм) меньше 150 мм`,
    });
  }

  if (!MATERIAL_MAP[mod.bodyMaterialId]) {
    issues.push({
      severity: 'warning',
      field: 'bodyMaterialId',
      message: `Материал корпуса "${mod.bodyMaterialId}" отсутствует в каталоге`,
    });
  }

  if ((mod.doorCount > 0 || mod.drawerCount > 0) && !MATERIAL_MAP[mod.frontMaterialId]) {
    issues.push({
      severity: 'warning',
      field: 'frontMaterialId',
      message: `Материал фасадов "${mod.frontMaterialId}" отсутствует в каталоге`,
    });
  }

  if (
    mod.frontStyle === 'profile-classic' &&
    mod.frontProfileId &&
    !FACADE_PROFILE_MAP[mod.frontProfileId]
  ) {
    issues.push({
      severity: 'warning',
      field: 'frontProfileId',
      message: `Профиль фрезеровки "${mod.frontProfileId}" не найден в каталоге`,
    });
  }

  return {
    valid: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}
