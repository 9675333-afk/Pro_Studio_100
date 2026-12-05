// @ts-check
/**
 * @file contracts.js — реестр контрактов PRO-lite, v2 (25.11.2026)
 * Источник имён: RESOLUTIONS.md §1 (имена заморожены) и RESOLUTIONS_v2.md §1–§6.
 * Задача реестра (I1): один список, по которому contract-check.js сверяет имена, владельцев и читателей.
 *
 * Поля записи:
 *   name      — замороженное имя контракта; для агрегата провода ключ SpecV1 (как в формате задачи)
 *   kind      — confirmed | projection | new | contract | port | deferred  (что это за тип)
 *   owner     — модуль карты §4, узел (C6, C9) или null, если владелец не назначен
 *   readers   — модули-читатели по карте §4; 'ui/*' — узлы U1–U8, 'Сборщик (внешний)' — вне контура
 *   definedIn — файл, где написаны поля; null = имя решено, поля не написаны
 *   note      — только там, где без него запись соврёт (нет писателя, имя на решении)
 *
 * Чего в реестре нет: имён из RESOLUTIONS.md §4.1 (CatalogItem, Hinge[], Drawer[], Fastener[],
 * LightingItem[], FillingItem[], KitchenFilling[], Profile[], Price, DimensionCommand) — это внутренности
 * модулей, границу они не пересекают. Отложенное §4.2 — в конце, kind: 'deferred'.
 */

/**
 * @typedef {Object} ContractEntry
 * @property {string} name
 * @property {'confirmed'|'projection'|'new'|'contract'|'port'|'deferred'} kind
 * @property {string|null} owner
 * @property {string[]} readers
 * @property {string|null} definedIn
 * @property {string} [note]
 */

/** @type {ContractEntry[]} */
const CONTRACTS = [
  // ─────────────────────────── провод cabinet_spec (Spec v1) ───────────────────────────
  { name: 'SpecV1', kind: 'projection', owner: 'export/bazis', readers: ['infra/stand', 'Сборщик (внешний)'], definedIn: 'types-projection.js', note: 'агрегат провода: 25 полей ядра + 22 поля границы' },
  { name: 'SpecOrder', kind: 'confirmed', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-confirmed.js' },
  { name: 'SpecCorpus', kind: 'confirmed', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-confirmed.js' },
  { name: 'SpecTop', kind: 'confirmed', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-confirmed.js' },
  { name: 'SpecSection', kind: 'confirmed', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-confirmed.js' },
  { name: 'SpecShelf', kind: 'confirmed', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-confirmed.js' },
  { name: 'SpecFill', kind: 'confirmed', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-confirmed.js' },
  { name: 'SpecColumn', kind: 'confirmed', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-confirmed.js' },
  { name: 'SpecMaterials', kind: 'confirmed', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-confirmed.js' },

  { name: 'SpecCorpusBoundary', kind: 'projection', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-projection.js' },
  { name: 'SpecDimensions', kind: 'projection', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-projection.js' },
  { name: 'SpecSectionBoundary', kind: 'projection', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-projection.js' },
  { name: 'SpecShelfBoundary', kind: 'projection', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-projection.js' },
  { name: 'SpecFillBoundary', kind: 'projection', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-projection.js' },
  { name: 'SpecMaterialsBoundary', kind: 'projection', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-projection.js', note: 'facadeKey — строка, остальные слоты — MaterialRef: разрыв 1' },
  { name: 'MaterialRef', kind: 'projection', owner: 'export/bazis', readers: ['export/bazis', 'Сборщик (внешний)'], definedIn: 'types-projection.js', note: 'name + article склеиваются в MaterialName (materialManager.js:137-140)' },
  { name: 'SpecNotesBoundary', kind: 'projection', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: 'types-projection.js', note: 'widthRounding — результат, не вход (RESOLUTIONS_v2 §5 поле 23)' },

  // ─────────────────────────── снимок и смета (types-new.js) ───────────────────────────
  { name: 'OrderSnapshot', kind: 'new', owner: 'core/snapshot', readers: ['calc/pricing', 'calc/estimate', 'render/scene', 'docs/*', 'export/bazis', 'export/blender'], definedIn: 'types-new.js', note: 'тонкий конверт: тело 9 ключей, status не хранится' },
  { name: 'OrderSnapshotBody', kind: 'new', owner: 'core/snapshot', readers: ['calc/pricing', 'calc/estimate', 'render/scene', 'docs/*', 'export/bazis', 'export/blender'], definedIn: 'types-new.js', note: 'ровно 9 ключей, закрытая схема; хешируется целиком' },
  { name: 'PinnedRef', kind: 'new', owner: 'core/snapshot', readers: ['calc/pricing', 'calc/estimate', 'render/scene', 'docs/*', 'export/bazis', 'export/blender'], definedIn: 'types-new.js' },
  { name: 'PinnedVersions', kind: 'new', owner: 'core/versions', readers: ['core/snapshot', 'calc/estimate', 'export/bazis'], definedIn: 'types-new.js' },
  { name: 'SnapshotSeal', kind: 'new', owner: 'core/snapshot', readers: ['core/snapshot', 'docs/*'], definedIn: 'types-new.js' },
  { name: 'SnapshotState', kind: 'new', owner: 'core/snapshot', readers: ['core/document', 'render/scene', 'docs/*', 'export/bazis'], definedIn: 'types-new.js', note: 'вычисляется, не хранится' },
  { name: 'SnapshotStateReason', kind: 'new', owner: 'core/snapshot', readers: ['core/document', 'docs/*'], definedIn: 'types-new.js' },
  { name: 'SnapshotStateResolution', kind: 'new', owner: 'core/snapshot', readers: ['core/document', 'render/scene', 'docs/*', 'export/bazis'], definedIn: 'types-new.js' },
  { name: 'Estimate', kind: 'new', owner: 'calc/estimate', readers: ['docs/*', 'ui/*'], definedIn: 'types-new.js', note: 'вне тела снимка: свой seal, свой priceListVersion' },
  { name: 'EstimateSnapshotRef', kind: 'new', owner: 'calc/estimate', readers: ['docs/*', 'core/snapshot'], definedIn: 'types-new.js' },
  { name: 'EstimateLine', kind: 'new', owner: 'calc/estimate', readers: ['docs/*', 'ui/*'], definedIn: 'types-new.js' },
  { name: 'EstimateTotals', kind: 'new', owner: 'calc/estimate', readers: ['docs/*', 'ui/*'], definedIn: 'types-new.js' },
  { name: 'EstimatePolicies', kind: 'new', owner: 'calc/estimate', readers: ['docs/*', 'calc/pricing'], definedIn: 'types-new.js' },
  { name: 'EstimateGap', kind: 'new', owner: 'calc/estimate', readers: ['docs/*', 'ui/*'], definedIn: 'types-new.js' },
  { name: 'EstimateSeal', kind: 'new', owner: 'calc/estimate', readers: ['docs/*'], definedIn: 'types-new.js' },

  // ─────────────────────────── порты (RESOLUTIONS_v2 §4) ───────────────────────────
  { name: 'StoragePort', kind: 'port', owner: 'infra/contracts', readers: ['core/document', 'core/storage', 'core/snapshot'], definedIn: null, note: 'append-only ревизии, tombstone, nextId' },
  { name: 'ClockPort', kind: 'port', owner: 'infra/contracts', readers: ['core/snapshot', 'calc/estimate', 'docs/*'], definedIn: null, note: 'фиксированное время на стенде' },
  { name: 'CatalogPort', kind: 'port', owner: 'infra/contracts', readers: ['core/validate', 'calc/estimate', 'calc/pricing', 'export/bazis'], definedIn: null, note: 'read-only каталог, версия в ответе' },
  { name: 'PricePort', kind: 'port', owner: 'infra/contracts', readers: ['calc/pricing', 'catalog/match'], definedIn: null, note: 'нет цены → null, не 0' },
  { name: 'RenderPort', kind: 'port', owner: 'infra/contracts', readers: ['render/scene', 'export/blender'], definedIn: null, note: 'headless-заглушка на стенде' },
  { name: 'DocsPort', kind: 'port', owner: 'infra/contracts', readers: ['docs/*'], definedIn: null, note: 'детерминированные байты на фикстуре' },
  { name: 'BazisPort', kind: 'port', owner: 'infra/contracts', readers: ['export/bazis', 'infra/stand'], definedIn: null, note: 'эталон — read-only фикстура, не рантайм' },

  // ─────────────────────────── контракты модулей (имена решены, поля нет) ───────────────────────────
  { name: 'ProjectFile v1', kind: 'contract', owner: 'core/storage', readers: ['core/document', 'core/validate', 'core/versions', 'core/diff'], definedIn: null, note: 'единственный носитель черновика' },
  { name: 'UiCommand v1', kind: 'contract', owner: 'core/document', readers: ['core/document'], definedIn: null, note: 'писатель — UI (узлы U1–U8)' },
  { name: 'ValidationReport v1', kind: 'contract', owner: 'core/validate', readers: ['core/document', 'core/snapshot', 'infra/stand'], definedIn: null, note: 'v2: + appliedDefaults[] и unresolved[] (§5)' },
  { name: 'Selection v1', kind: 'contract', owner: 'core/document', readers: ['render/scene', 'ui/*'], definedIn: null },
  { name: 'VersionManifest v1', kind: 'contract', owner: 'core/versions', readers: ['core/snapshot', 'core/storage', 'core/diff', 'calc/pricing'], definedIn: null, note: 'единственный владелец версий (RESOLUTIONS_v2 §1.5)' },
  { name: 'CabinetConfig v1', kind: 'contract', owner: 'C6 (развёртка)', readers: ['C6 (развёртка)', 'core/validate'], definedIn: null, note: 'модуль развёртки в карте §4 не заведён' },
  { name: 'RoomModel v1', kind: 'contract', owner: 'import/plan', readers: ['render/scene', 'docs/*', 'core/validate'], definedIn: null, note: 'поля не описаны ни в одном входе' },
  { name: 'ProductModel v1', kind: 'contract', owner: 'C6 (развёртка)', readers: ['render/scene', 'export/blender', 'docs/*'], definedIn: null, note: 'не собирается ни одним модулем (Р2 Д12)' },
  { name: 'Placement v1', kind: 'contract', owner: 'import/plan', readers: ['render/scene', 'import/plan'], definedIn: null, note: 'второй конец — ProductModel (C6), которого нет' },
  { name: 'FragmentDescriptor v1', kind: 'contract', owner: 'catalog/import', readers: ['render/scene', 'core/document', 'export/bazis'], definedIn: null, note: 'полей нет ни в одном плане' },
  { name: 'FragmentRef v1', kind: 'contract', owner: 'core/document', readers: ['core/document', 'render/scene'], definedIn: null, note: 'payload drag U2→U6' },
  { name: 'DocumentTemplate v1', kind: 'contract', owner: null, readers: ['docs/*'], definedIn: null, note: 'писатель D6 не назначен; шаблонов нет' },
  { name: 'DocumentSet v1', kind: 'contract', owner: 'docs/*', readers: ['docs/*', 'ui/*'], definedIn: null, note: 'выход C12; поля не написаны' },
  { name: 'PricingPolicy v1', kind: 'contract', owner: 'calc/pricing', readers: ['calc/pricing', 'calc/estimate', 'docs/*'], definedIn: null },
  { name: 'SalonConfig', kind: 'contract', owner: 'calc/pricing', readers: ['calc/pricing', 'calc/estimate', 'core/validate', 'docs/*'], definedIn: null, note: 'наценки и скидки; с CalcRules не сливать' },
  { name: 'CalcRules', kind: 'contract', owner: 'C9 (BOM)', readers: ['calc/estimate', 'export/bazis'], definedIn: null, note: 'правила раскроя/сборки и дефолты §5; модуля C9 в карте нет' },
  { name: 'PriceBook v1', kind: 'contract', owner: null, readers: ['calc/pricing', 'catalog/match'], definedIn: null, note: 'писатель D5 не назначен; закупка ≠ продажа' },
  { name: 'MaterialCatalog v1', kind: 'contract', owner: null, readers: ['core/validate', 'calc/estimate', 'export/bazis'], definedIn: null, note: 'писатель D3 не назначен' },
  { name: 'HardwareCatalog v1', kind: 'contract', owner: null, readers: ['calc/estimate', 'C9 (BOM)'], definedIn: null, note: 'писатель D4 не назначен' },
  { name: 'LaborNorms v1', kind: 'contract', owner: null, readers: ['calc/estimate'], definedIn: null, note: 'норм труда в коде нет' },
  { name: 'BOM v1', kind: 'contract', owner: 'C9 (BOM)', readers: ['docs/*', 'calc/estimate', 'export/blender'], definedIn: null },
  { name: 'Catalog v1', kind: 'contract', owner: 'catalog/import', readers: ['core/validate', 'render/scene', 'export/bazis'], definedIn: null, note: 'писатель A4; файла _новинки.js нет' },
  { name: 'Map v1', kind: 'contract', owner: 'catalog/import', readers: ['core/validate', 'render/scene'], definedIn: null, note: 'поля подтверждены (Р2 Д5)' },
  { name: 'ScanResult v1', kind: 'contract', owner: 'catalog/import', readers: ['catalog/import'], definedIn: null, note: 'схема снимка фрагмента не подтверждена (Р2 Д11)' },
  { name: 'RenderResult v1', kind: 'contract', owner: 'render/scene', readers: ['render/scene', 'export/blender', 'ui/*'], definedIn: null },
  { name: 'ViewsSnapshot v1', kind: 'contract', owner: 'render/scene', readers: ['render/scene', 'ui/*', 'docs/*'], definedIn: null, note: 'владелец видов не определён (П1 §10.5)' },
  { name: 'Job v1', kind: 'contract', owner: 'export/bazis', readers: ['export/bazis', 'infra/stand'], definedIn: null, note: 'job.json не читается нигде (Р2 Д8)' },
  { name: 'Facts v1', kind: 'contract', owner: 'infra/stand', readers: ['infra/stand'], definedIn: null, note: 'facts.json нет (Р2 Д2)' },
  { name: 'DiffResult', kind: 'deferred', owner: 'core/diff', readers: ['core/diff', 'ui/*'], definedIn: null, note: 'срезы: изделия (added/removed/changed), материалы (changed), количества (changed), цены (changed + reason: priceListVersion/наценка). Геометрия — опционально. Реализация — после MVP' },
  { name: 'PriceMatchResult', kind: 'contract', owner: 'catalog/match', readers: ['catalog/match', 'calc/pricing'], definedIn: null },
  { name: 'Underlay', kind: 'contract', owner: 'import/plan', readers: ['import/plan', 'render/scene'], definedIn: null, note: '0 вхождений в коде (Р2 Д11)' },
  { name: 'UserRole', kind: 'contract', owner: 'calc/pricing', readers: ['calc/pricing', 'core/document'], definedIn: null, note: 'роль внутри SalonConfig' },

  // ─────────────────────────── отложено (RESOLUTIONS.md §4.2) ───────────────────────────
  { name: 'RuleRegistry v1', kind: 'deferred', owner: 'infra/contracts', readers: ['core/validate', 'C5 (правила)'], definedIn: null, note: 'реестр правил I4 — после стенда' },
  { name: 'RuleDecision v1', kind: 'deferred', owner: 'C5 (правила)', readers: ['C6 (развёртка)', 'core/validate'], definedIn: null, note: 'выход C5' },
  { name: 'TestReport v1', kind: 'deferred', owner: 'infra/stand', readers: ['infra/stand'], definedIn: null, note: 'стенд I2' },
  { name: 'TypeCheckReport v1', kind: 'deferred', owner: 'infra/stand', readers: ['infra/stand'], definedIn: null, note: 'tsc --noEmit, I5' },
  { name: 'SchemaBundle v1', kind: 'deferred', owner: 'infra/contracts', readers: ['infra/contracts', 'infra/stand'], definedIn: null, note: 'собирается из этого реестра, I1' },
  { name: 'LogEvent v1', kind: 'deferred', owner: 'infra/contracts', readers: ['infra/contracts'], definedIn: null, note: 'полей в логе нет (Р2 Д15)' },
];

// Экспорт для contract-check.js (Node). В браузере module нет — строка не выполняется.
// @ts-ignore — module объявлен средой Node, а не нашим кодом
if (typeof module !== 'undefined') module.exports = { CONTRACTS };
