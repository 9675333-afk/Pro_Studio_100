import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');

const errors = [];
const warnings = [];

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

// 1. Core Single-Source-of-Truth files must exist
const REQUIRED_FILES = [
  'src/data/constructionRules.ts',
  'src/data/hardwareCatalog.ts',
  'src/utils/partSpecBuilder.ts',
  'src/utils/costCalculator.ts',
  'src/utils/moduleValidator.ts',
  'src/utils/dimTools.ts',
  'src/three/moduleThumbnails.ts',
  'src/utils/webglSupport.ts',
];

for (const rel of REQUIRED_FILES) {
  if (!fs.existsSync(path.join(ROOT, rel))) {
    errors.push(`Отсутствует обязательный модуль архитектуры: ${rel}`);
  }
}

// 2. Scan src/ files for architectural boundary & hygiene invariants
const srcFiles = walkFiles(SRC_DIR);

for (const abs of srcFiles) {
  const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
  const content = fs.readFileSync(abs, 'utf8');

  // 2a. UI components must read specs via partSpecBuilder.ts, never raw constructionRules or hardwareCatalog
  if (rel.startsWith('src/components/')) {
    if (/from\s+['"][^'"]*constructionRules['"]/.test(content)) {
      errors.push(`${rel}: UI-компонент импортирует constructionRules напрямую в обход partSpecBuilder.ts`);
    }
    if (/from\s+['"][^'"]*hardwareCatalog['"]/.test(content)) {
      errors.push(`${rel}: UI-компонент импортирует hardwareCatalog напрямую в обход partSpecBuilder.ts`);
    }
  }

  // 2b. Active code must never import from archive/
  if (/from\s+['"][^'"]*archive\//.test(content)) {
    errors.push(`${rel}: активный код импортирует файлы из archive/`);
  }

  // 2c. No translator wrapper or dim- prefix regressions
  if (/dimToolModeToDrawingTool|drawingToolToDimToolMode|'dim-(linear|reverse|chain|baseline|radial|diameter|rapid-overall|rapid-interior)'/.test(content)) {
    errors.push(`${rel}: обнаружен возврат переходников или старых имён 'dim-*'`);
  }

  // 2d. No hidden-line regressions in UI or builder (allowed only at storage/DSL import normalization)
  const allowedHiddenLineBoundary = rel === 'src/App.tsx' || rel === 'src/utils/scenarioDsl.ts';
  if (!allowedHiddenLineBoundary && /['"]hidden-line['"]/.test(content)) {
    errors.push(`${rel}: обнаружен устаревший режим 'hidden-line' вне границ импорта`);
  }
}

// 3. Ensure unused static asset bloat stays out of public/assets/aistudio/
const assetsDir = path.join(ROOT, 'public/assets/aistudio');
if (fs.existsSync(assetsDir)) {
  const allSrcText = srcFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  for (const name of fs.readdirSync(assetsDir)) {
    if (!allSrcText.includes(name)) {
      warnings.push(`public/assets/aistudio/${name} не упоминается в src/`);
    }
  }
}

for (const w of warnings) console.warn(`warn  ${w}`);
for (const e of errors) console.error(`error ${e}`);

if (errors.length > 0) {
  console.error(`\nПроверка контрактов провалена: ${errors.length} ошибок, ${warnings.length} предупреждений.`);
  process.exit(1);
}

console.log(`Контракты архитектуры в норме: 0 ошибок, ${warnings.length} предупреждений (${srcFiles.length} файлов проверено).`);
