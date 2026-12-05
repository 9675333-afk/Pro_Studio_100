// @ts-check
/**
 * @file release.js — композиционный корень выпуска, v3.0 (мерж, 26.11.2026)
 * Единственное место, где разрешены вызовы module → module (PL §3.1, решение D-1).
 * Модуль не хранит данных и не владеет контрактами: только порядок вызовов, идемпотентность
 * и деградация. Все зависимости приходят параметром deps — это делает порядок проверяемым
 * тестом без подмены глобальных модулей.
 *
 * Мерж:
 *   • каркас, сигнатуры и порядок шагов — Версия 1 (app/release.js): publish/preview/recalculate
 *     возвращают ReleaseReport, зависимости — ReleaseDeps;
 *   • константы RELEASE_STAGES и SEAL_AFTER_STAGE — Версия 2 (app/release.autoclaw.js);
 *   • preview(): этапы 4–7 остаются 'pending' — Версия 2 (UX §8.1);
 *   • blockedReleaseReport больше не экспортируется: внутренняя функция (§5 правила мержа).
 *
 * Конвейер (UX §8.2; PL §3.5):
 *   0. flush        core/document      применить UiCommand, получить черновик
 *   1. validate     core/validate      applyDefaults: отбор изделий, дефолты, unresolved
 *   2. unfold       C6 (развёртка)     CabinetConfig + RoomModel + CalcRules → ProductModel
 *   3. persist      core/storage       ревизии ProductModel → productRefs
 *   4. drawings     DrawingSnapshot    этап 2 UX: 5 видов и размерные цепи
 *   5. bom          BomV1              этап 3 UX: детали, кромка, фурнитура, крепёж, раскрой
 *   6. build+seal   core/snapshot      точка невозврата; между этапами 3 и 4 UX
 *   7. estimate     calc/estimate      по снимку и BOM; отдельный артефакт (R2 §1.4)
 *   8. fan-out      render/scene, docs/*, export/bazis, export/blender
 *   9. resolveState core/snapshot      state + reasons; собрать ReleaseReport
 *
 * Запрещено (PL §3.1): писать в body снимка, откатывать seal, вызывать export/bazis до seal,
 * скрывать причину деградации. Сбой — строка отчёта, не исключение (PL §3.6 правило 1).
 *
 * Типы: ./types-release.js (DrawingSnapshot, BomV1, ReleaseReport), ../types-new.js
 * (OrderSnapshot, Estimate). Поля CabinetConfig/RoomModel/ProductModel/CalcRules здесь
 * не дублируются: они в C6-развёртка-контракт.md; в коде — только маркеры.
 */

/* ═══════════════ маркеры контрактов C6: поля — в C6-развёртка-контракт.md ═══════════════ */

/**
 * @what   Маркер CabinetConfig v1 — черновик изделия (L1)
 * @in     core/document, экран «Модель»
 * @out    core/validate → C6
 * @inv    поля здесь намеренно не объявлены (contracts.js:84 — definedIn: null);
 *         полный состав — C6-развёртка-контракт.md §3.1
 * @depends —
 * @typedef {Object} CabinetConfig
 */

/**
 * @what   Маркер RoomModel v1 — комната (L0)
 * @in     import/plan
 * @out    C6 (только сторона открывания), render/scene, docs/*
 * @inv    поля не объявлены (contracts.js:85); для C6 значим один факт — сторона открывания при N>1
 * @depends —
 * @typedef {Object} RoomModel
 */

/**
 * @what   Маркер ProductModel v1 — развёрнутая геометрия изделия (L2)
 * @in     C6
 * @out    C9 (BOM), чертежи, render/scene, export/blender, docs/*
 * @inv    поля не объявлены (contracts.js:86); состав — C6-развёртка-контракт.md §4;
 *         в коде только маркер — правило мержа 2
 * @depends C6
 * @typedef {Object} ProductModel
 */

/**
 * @what   Маркер CalcRules — правила раскроя, сборки и дефолты §5
 * @in     C9 (владелец, contracts.js:94)
 * @out    C6, calc/estimate, export/bazis
 * @inv    читается только запиненная версия (`body.versions.calcRulesVersion`), не текущая (§5.1 п.2)
 * @depends —
 * @typedef {Object} CalcRules
 */

// Новые контракты выпуска — из types-release.js.
/** @typedef {import('../contracts/types-release.js').AppliedDefault} AppliedDefault */
/** @typedef {import('../contracts/types-release.js').BomV1} BomV1 */
/** @typedef {import('../contracts/types-release.js').DrawingSnapshot} DrawingSnapshot */
/** @typedef {import('../contracts/types-release.js').ReleaseReport} ReleaseReport */
/** @typedef {import('../contracts/types-release.js').ReleaseArtifact} ReleaseArtifact */
/** @typedef {import('../contracts/types-release.js').ReleaseArtifactStep} ReleaseArtifactStep */
/** @typedef {import('../contracts/types-release.js').ReleaseArtifactKind} ReleaseArtifactKind */
/** @typedef {import('../contracts/types-release.js').ReleaseExcluded} ReleaseExcluded */
/** @typedef {import('../contracts/types-release.js').ReleaseWarning} ReleaseWarning */
/** @typedef {import('../contracts/types-release.js').UnresolvedField} UnresolvedField */
// Снимок и смета — модульные типы types-new.js, не переобъявляются.
/** @typedef {import('../contracts/types-new.js').OrderSnapshot} OrderSnapshot */
/** @typedef {import('../contracts/types-new.js').Estimate} Estimate */
/** @typedef {import('../contracts/types-new.js').PinnedRef} PinnedRef */
/** @typedef {import('../contracts/types-new.js').PinnedVersions} PinnedVersions */
/** @typedef {import('../contracts/types-new.js').SnapshotStateResolution} SnapshotStateResolution */

/** @type {number} */
const RELEASE_SCHEMA_VERSION = 1;

/* ═══════════ константы конвейера: из Версии 2, имена этапов — Версии 1 ═══════════ */

/**
 * Порядок этапов = порядок stepper'а (UX §8.2). Менять только вместе с UX.
 * Имена — из ReleaseArtifactStep Версии 1: 'documents', а не 'docs' Версии 2.
 * @type {ReadonlyArray<ReleaseArtifactStep>}
 */
const RELEASE_STAGES = Object.freeze([
  'validate',
  'drawings',
  'bom',
  'estimate',
  'render',
  'documents',
  'export',
]);

/**
 * После какого этапа пишется снимок. До него — «Отмена», после — только «Закрыть» и «Повторить»
 * по артефактам (UX §8.2). Этапом не является: это транзакция, а не строка прогресса.
 * @type {ReleaseArtifactStep}
 */
const SEAL_AFTER_STAGE = 'bom';

/* ═════════════════════════════ входные запросы ═════════════════════════════ */

/**
 * @what   Запрос выпуска
 * @in     кнопка «Выпустить» (UX §8)
 * @out    publish()
 * @inv    orderId непуст; forceNewVersion=true — выпустить N+1 даже при совпадении тела (PL §3.2)
 * @depends core/document (flush)
 * @typedef {Object} ReleasePublishRequest
 * @property {string} orderId
 * @property {boolean} [forceNewVersion]
 * @property {string} [requestedBy]
 */

/**
 * @what   Запрос предпросмотра выпуска
 * @in     открытие модала «Выпуск» (UX §8.1)
 * @out    preview()
 * @inv    ничего не пишет; orderId непуст
 * @depends core/document (flush)
 * @typedef {Object} ReleasePreviewRequest
 * @property {string} orderId
 */

/**
 * @what   Запрос пересчёта по запечатанному снимку
 * @in     кнопка «Пересчитать» (UX §7.3) или «Повторить» по документам
 * @out    recalculate()
 * @inv    snapshotId непуст; seal не повторяется, body снимка не меняется (R2 §1.4)
 * @depends core/storage (getSnapshot), calc/estimate
 * @typedef {Object} ReleaseRecalculateRequest
 * @property {string} orderId
 * @property {string} snapshotId
 * @property {string|null} [priceListVersion]
 * @property {string} [requestedBy]
 */

/* ═════════════════════════ черновик и валидация ═════════════════════════ */

/**
 * @what   Черновик заказа, каким его отдаёт core/document
 * @in     document.flush(orderId)
 * @out    preflight и publish
 * @inv    room=null — законное «заказ без комнаты»; products непуст либо E-NO-PROJECT
 * @depends ProjectFile v1 (поля у core/document)
 * @typedef {Object} ReleaseDraft
 * @property {string} orderId
 * @property {RoomModel|null} room
 * @property {ReleaseDraftProduct[]} products
 */

/**
 * @what   Изделие в черновике
 * @in     ProjectFile.products
 * @out    validate.applyDefaults, C6.unfold
 * @inv    id стабилен между выпусками; config — L1, release его не читает
 * @depends CabinetConfig v1
 * @typedef {Object} ReleaseDraftProduct
 * @property {string} id
 * @property {string} name
 * @property {CabinetConfig} config
 */

/**
 * @what   Проекция ValidationReport v1, которую читает Оркестратор
 * @in     core/validate.applyDefaults (§5.3)
 * @out    отбор изделий, excluded[], appliedDefaults[], unresolved[]
 * @inv    normalized — копия входа, не мутация; errors/warnings с адресом; коды машинные (R2 §5.3)
 * @depends ValidationReport v1 (владелец core/validate; полей в contracts.js нет)
 * @typedef {Object} ReleaseValidation
 * @property {CabinetConfig} normalized
 * @property {ReleaseFinding[]} errors
 * @property {ReleaseFinding[]} warnings
 * @property {AppliedDefault[]} appliedDefaults
 * @property {UnresolvedField[]} unresolved
 */

/**
 * @what   Ошибка или предупреждение с адресом
 * @in     core/validate, calc/estimate, export/bazis
 * @out    included/excluded и artifacts[].code
 * @inv    code машинный; path — как в спеке; productId=null — замечание уровня заказа
 * @depends —
 * @typedef {Object} ReleaseFinding
 * @property {string} code
 * @property {string} path
 * @property {string} detail
 * @property {string|null} productId
 */

/**
 * @what   Контекст подстановок §5.3 для одного изделия
 * @in     core/versions + порты справочников
 * @out    validate.applyDefaults
 * @inv    versions — значения, а не ссылка; calcRules — по запиненной версии; placement может быть null
 * @depends CalcRules, SalonConfig, CatalogPort, Placement v1
 * @typedef {Object} ReleaseDefaultContext
 * @property {PinnedVersions} versions
 * @property {CalcRules} calcRules
 * @property {Object} salonConfig                            // SalonConfig — контракт calc/pricing, поля не описаны
 * @property {Object} catalog                                // CatalogPort: material/variants/defaultShelfVariant/corpus
 * @property {Object|null} placement                         // Placement v1: сторона открывания при N>1 (§5 поле 11)
 */

/* ═══════════════════════════════ C6 (развёртка) ═══════════════════════════════ */

/**
 * @what   Контекст развёртки
 * @in     release собирает из versions/rules/room/validation/catalog
 * @out    unfold(config, ctx) → ProductModel
 * @inv    calcRulesVersion — запиненная; room=null допустим; validation — пропуск, повторной проверки нет;
 *         catalog — значения запиненной версии, а не живой порт (иначе contentHash не воспроизводим)
 * @depends C6-развёртка-контракт.md §2–§3
 * @typedef {Object} UnfoldContext
 * @property {CalcRules} calcRules
 * @property {string} calcRulesVersion
 * @property {RoomModel|null} room
 * @property {ReleaseValidation} validation
 * @property {Object} catalog                                // снимок каталога: corpus(type)/material(key)/variants(kind)/defaultShelfVariant()
 * @property {string|null} catalogVersion
 */

/**
 * @what   Одна адресная ошибка развёртки
 * @in     C6.unfold
 * @out    artifacts[] с E-GEOMETRY и paths[]
 * @inv    code машинный; path — как в спеке (`sections[1].fill[0]`); detail — одна строка
 * @depends —
 * @typedef {Object} UnfoldError
 * @property {string} code
 * @property {string} path
 * @property {string} detail
 */

/**
 * @what   Результат развёртки: модель или полный список адресных ошибок
 * @in     C6.unfold
 * @out    productRefs либо artifacts[] с E-GEOMETRY
 * @inv    при ok=false модель не возвращается частично; errors непуст; возвращаются все найденные
 *         ошибки, а не первая (UX §6.6)
 * @depends ProductModel v1
 * @typedef {{ok: true, model: ProductModel} | {ok: false, errors: UnfoldError[]}} UnfoldResult
 */

/* ═════════════════════════════ порты модулей ═════════════════════════════ */

/**
 * @what   core/document: применить команды и отдать черновик
 * @in     orderId
 * @out    ReleaseDraft|null
 * @inv    null — проекта нет (E-NO-PROJECT); побочных записей снимка нет
 * @depends core/document, UiCommand v1
 * @typedef {Object} ReleaseDocumentPort
 * @property {(orderId: string) => Promise<ReleaseDraft|null>} flush
 */

/**
 * @what   core/validate: нормализация и отбор изделий
 * @in     CabinetConfig + ReleaseDefaultContext
 * @out    ReleaseValidation
 * @inv    чистая функция; на одном входе и ctx — один результат; вход не мутируется (R2 §5.3)
 * @depends core/validate, ValidationReport v1
 * @typedef {Object} ReleaseValidatePort
 * @property {(config: CabinetConfig, ctx: ReleaseDefaultContext) => Promise<ReleaseValidation>} applyDefaults
 */

/**
 * @what   core/versions: текущий манифест версий
 * @in     —
 * @out    PinnedVersions (ровно 5 значений)
 * @inv    единственный владелец версий (R2 §1.5); значения, не ссылка
 * @depends core/versions
 * @typedef {Object} ReleaseVersionsPort
 * @property {() => Promise<PinnedVersions>} current
 */

/**
 * @what   CalcRules по запиненной версии
 * @in     versions.calcRulesVersion
 * @out    правила для C6, BOM и чертежей
 * @inv    null — правил нет: E-RULES-MISSING, дефолтов не выдумываем (R2 §5.1)
 * @depends core/versions, C9 (BOM)
 * @typedef {Object} ReleaseRulesPort
 * @property {(version: string|null) => Promise<CalcRules|null>} load
 */

/**
 * @what   Голова снимка заказа для идемпотентности и nextVersion
 * @in     orderId
 * @out    publish: сравнение canon(body); preview: nextSnapshotVersion = head+1
 * @inv    hash — `sha256:<hex>`; null — снимков ещё нет
 * @depends core/storage
 * @typedef {Object} ReleaseSnapshotHead
 * @property {string} snapshotId
 * @property {number} snapshotVersion
 * @property {string} hash
 */

/**
 * @what   Хранилище, каким его видит Оркестратор
 * @in     publish/recalculate
 * @out    ревизии, снимки, сметы
 * @inv    append-only: putProductRevision создаёт ревизию, не перезаписывает; attachEstimate
 *         меняет только estimateRef вне body (R2 §1.4, §3.5)
 * @depends StoragePort (R2 §4)
 * @typedef {Object} ReleaseStorage
 * @property {(kind: 'room'|'product', id: string) => Promise<PinnedRef|null>} head
 * @property {(id: string, rev: number) => Promise<ProductModel|null>} getProduct
 * @property {(model: ProductModel) => Promise<PinnedRef>} putProductRevision
 * @property {(orderId: string) => Promise<ReleaseSnapshotHead|null>} headSnapshot
 * @property {(snapshotId: string) => Promise<OrderSnapshot|null>} getSnapshot
 * @property {(estimate: Estimate) => Promise<void>} putEstimate
 * @property {(snapshotId: string, estimate: Estimate) => Promise<void>} attachEstimate
 */

/**
 * @what   Вход core/snapshot.build
 * @in     orderId, derivedFrom, roomRef, productRefs, versions
 * @out    OrderSnapshot с seal=null
 * @inv    ровно 9 ключей body; productRefs отсортированы по id; roomRef либо полный, либо null (R2 §1.1)
 * @depends core/snapshot
 * @typedef {Object} ReleaseSnapshotInput
 * @property {string} orderId
 * @property {string|null} derivedFrom
 * @property {PinnedRef|null} roomRef
 * @property {PinnedRef[]} productRefs
 * @property {PinnedVersions} versions
 */

/**
 * @what   Результат seal: снимок или отказ
 * @in     core/snapshot.seal
 * @out    publish: либо snapshotId, либо result='blocked'
 * @inv    ok=false не оставляет записанного снимка; code из §3.5 (например seal/version-taken)
 * @depends core/snapshot
 * @typedef {{ok: true, snapshot: OrderSnapshot} | {ok: false, code: string, detail: string}} SealResult
 */

/**
 * @what   core/snapshot, каким его видит Оркестратор
 * @in     build/seal/resolveState
 * @out    снимок и его вычисленное состояние
 * @inv    build ничего не пишет; seal — единственная запись; resolveState — чистая (R2 §1.5, §3.4)
 * @depends core/snapshot
 * @typedef {Object} ReleaseSnapshotPort
 * @property {(input: ReleaseSnapshotInput) => OrderSnapshot} build
 * @property {(draft: OrderSnapshot) => Promise<SealResult>} seal
 * @property {(snapshot: OrderSnapshot) => Promise<SnapshotStateResolution>} resolveState
 */

/**
 * @what   C6: развёртка конфигурации в сборку
 * @in     CabinetConfig + UnfoldContext
 * @out    ProductModel
 * @inv    чистая функция; один вход — один contentHash (C6-контракт §7); ошибки — UnfoldResult
 * @depends C6 (развёртка)
 * @typedef {(config: CabinetConfig, ctx: UnfoldContext) => Promise<UnfoldResult>} UnfoldFn
 */

/**
 * @what   Чертежи: ProductModel → DrawingSnapshot
 * @in     запиненная ревизия модели + CalcRules
 * @out    DrawingSnapshot
 * @inv    ровно 5 видов либо 0 при error; размеры из модели, не рисуются руками (UX §5.3)
 * @depends docs чертежей (модуль не заведён), DrawingSnapshot
 * @typedef {Object} ReleaseDrawingsPort
 * @property {(model: ProductModel, rules: CalcRules) => Promise<DrawingSnapshot>} build
 */

/**
 * @what   C9 (BOM): ProductModel → BomV1
 * @in     запиненная ревизия модели + CalcRules
 * @out    BomV1
 * @inv    qty = числу экземпляров; материал/кромка не выдумываются (UX §6.6);
 *         fasteners и binding возвращены из Версии 1
 * @depends C9 (BOM)
 * @typedef {Object} ReleaseBomPort
 * @property {(model: ProductModel, rules: CalcRules) => Promise<BomV1>} build
 */

/**
 * @what   calc/estimate: снимок + BOM → Estimate
 * @in     OrderSnapshot, BomV1[] (по изделиям, порядок по sourceRef.id)
 * @out    Estimate с accuracy и gaps
 * @inv    нет цены → null, не 0; пересчёт = estimateRev+1 (R2 §1.4, PM Р3)
 * @depends calc/estimate, Estimate
 * @typedef {Object} ReleaseEstimatePort
 * @property {(snapshot: OrderSnapshot, boms: BomV1[]) => Promise<Estimate>} calculate
 */

/**
 * @what   Сводка рендера для отчёта
 * @in     render/scene
 * @out    artifacts[] этапа render
 * @inv    viewCount ≥ 0; renderId непуст при успехе
 * @depends RenderResult v1 (владелец render/scene)
 * @typedef {Object} ReleaseRenderSummary
 * @property {string} renderId
 * @property {number} viewCount
 */

/**
 * @what   render/scene, каким его видит Оркестратор
 * @in     sealed-снимок
 * @out    ReleaseRenderSummary
 * @inv    без сети; сбой не отменяет выпуск (UX §8.4)
 * @depends render/scene
 * @typedef {Object} ReleaseRenderPort
 * @property {(snapshot: OrderSnapshot) => Promise<ReleaseRenderSummary>} scene
 */

/**
 * @what   Вход docs/*: всё, из чего собираются два пакета
 * @in     снимок, смета, чертежи, BOM
 * @out    DocumentSet v1
 * @inv    снимок sealed; смета может быть unpriced; чертежи/BOM — от запиненных ревизий
 * @depends docs/*, DocumentSet v1
 * @typedef {Object} ReleaseDocsInput
 * @property {OrderSnapshot} snapshot
 * @property {Estimate} estimate
 * @property {DrawingSnapshot[]} drawings
 * @property {BomV1[]} boms
 */

/**
 * @what   Статус одного пакета документов
 * @in     docs.build
 * @out    artifacts[] с package
 * @inv    ready→ok, partial→degraded, no-template/skipped→skipped; code объясняет причину
 * @depends DocumentSet v1, DocumentTemplate v1
 * @typedef {Object} ReleaseDocumentPackage
 * @property {'commercial'|'technical'} package
 * @property {'ready'|'partial'|'no-template'|'skipped'} status
 * @property {number|null} pages
 * @property {string|null} contentHash
 * @property {string|null} code
 * @property {string} detail
 */

/**
 * @what   Результат сборки документов
 * @in     docs.build
 * @out    artifacts[] этапа documents
 * @inv    packages содержит оба пакета либо пуст при полном отказе
 * @depends DocumentSet v1
 * @typedef {Object} ReleaseDocuments
 * @property {string} documentSetId
 * @property {ReleaseDocumentPackage[]} packages
 */

/**
 * @what   docs/*, каким его видит Оркестратор
 * @in     ReleaseDocsInput
 * @out    ReleaseDocuments
 * @inv    нет шаблона → no-template, не исключение; байты детерминированы на фикстуре (R2 §4)
 * @depends docs/*, DocsPort
 * @typedef {Object} ReleaseDocsPort
 * @property {(input: ReleaseDocsInput) => Promise<ReleaseDocuments>} build
 */

/**
 * @what   Итог экспорта Spec v1 по одному изделию
 * @in     export/bazis
 * @out    artifacts[] этапа export
 * @inv    fieldsTotal=25; fieldsOk ≤ 25; errors с полями спеки
 * @depends export/bazis, Spec v1
 * @typedef {Object} ReleaseSpecExport
 * @property {string|null} specId
 * @property {number} fieldsOk
 * @property {number} fieldsTotal
 * @property {ReleaseFinding[]} errors
 */

/**
 * @what   export/bazis, каким его видит Оркестратор
 * @in     sealed-снимок + BOM изделия
 * @out    ReleaseSpecExport
 * @inv    вызывать только после seal (PL §3.1); ошибки — по полям, не исключение
 * @depends export/bazis, BazisPort
 * @typedef {Object} ReleaseBazisPort
 * @property {(snapshot: OrderSnapshot, bom: BomV1) => Promise<ReleaseSpecExport>} export
 */

/**
 * @what   Сводка сцены Blender
 * @in     export/blender
 * @out    artifacts[] этапа export
 * @inv    sceneId непуст при успехе
 * @depends Scene v1
 * @typedef {Object} ReleaseSceneSummary
 * @property {string} sceneId
 */

/**
 * @what   export/blender, каким его видит Оркестратор
 * @in     sealed-снимок
 * @out    ReleaseSceneSummary
 * @inv    сбой — строка artifacts[], не отмена выпуска
 * @depends export/blender
 * @typedef {Object} ReleaseBlenderPort
 * @property {(snapshot: OrderSnapshot) => Promise<ReleaseSceneSummary>} export
 */

/**
 * @what   Время выпуска
 * @in     —
 * @out    ISO-8601 UTC в startedAt/finishedAt/checkedAt
 * @inv    на стенде фиксировано; в хеш снимка не входит (R2 §3.2)
 * @depends ClockPort
 * @typedef {Object} ReleaseClockPort
 * @property {() => string} now
 */

/**
 * @what   Полный набор зависимостей композиционного корня
 * @in     собирается в composition root приложения
 * @out    publish/preview/recalculate
 * @inv    все ключи обязательны; порядок вызовов задаёт release, не deps;
 *         набор — Версия 1 (15 полей, а не 12: без bazis/blender/clock этапы export и время нечем вызвать)
 * @depends порты R2 §4 и модули C6/C9
 * @typedef {Object} ReleaseDeps
 * @property {ReleaseDocumentPort} document
 * @property {ReleaseValidatePort} validate
 * @property {ReleaseVersionsPort} versions
 * @property {ReleaseRulesPort} rules
 * @property {UnfoldFn} unfold
 * @property {ReleaseStorage} storage
 * @property {ReleaseSnapshotPort} snapshot
 * @property {ReleaseDrawingsPort} drawings
 * @property {ReleaseBomPort} bom
 * @property {ReleaseEstimatePort} estimate
 * @property {ReleaseRenderPort} render
 * @property {ReleaseDocsPort} docs
 * @property {ReleaseBazisPort} bazis
 * @property {ReleaseBlenderPort} blender
 * @property {ReleaseClockPort} clock
 */

/* ═══════════════════════════════ публичный API ═══════════════════════════════ */

/**
 * Выпуск заказа: preflight → C6 → ревизии изделий → чертежи/BOM → seal → смета → веер.
 *
 * @param {ReleasePublishRequest} request
 * @param {ReleaseDeps} deps
 * @returns {Promise<ReleaseReport>}
 *
 * @remarks
 * Порядок обязателен (UX §8.2; PL §3.5):
 *  1. document.flush(orderId). null → E-NO-PROJECT, result='blocked'.
 *  2. versions.current(); rules.load(versions.calcRulesVersion). null → E-RULES-MISSING:
 *     без запиненной версии правил дефолтов нет (R2 §5.1).
 *  3. Для каждого изделия validate.applyDefaults(config, ctx).
 *     E-CORPUS-TYPE / E-SECTION-MATERIAL → excluded[], изделие не идёт в productRefs (R2 §5.5).
 *  4. Для каждого включённого unfold(config, ctx). ok=false → E-GEOMETRY, result='blocked' (UX §8.4).
 *  5. storage.putProductRevision(model) → PinnedRef; productRefs сортируются по id (R2 §3.3 R5).
 *  6. drawings.build и bom.build на каждую ревизию — этапы 2–3 UX (до seal).
 *  7. snapshot.build({orderId, derivedFrom, roomRef, productRefs, versions}) → draft;
 *     snapshot.seal(draft) — точка невозврата. Идемпотентность: если headSnapshot того же
 *     orderId даёт тот же canon(body) и !forceNewVersion — вернуть существующий snapshotId,
 *     не создавать N+1 (PL §3.4). Ошибка seal → result='blocked', дальше не идём.
 *  8. estimate.calculate(sealed, boms); storage.putEstimate + storage.attachEstimate.
 *     estimateRef вне body (R2 §1.4). Сбой сметы не отменяет seal: accuracy='unpriced', result='core'.
 *  9. Веер: render.scene; docs.build; bazis.export по каждому BOM; blender.export.
 *     Каждый сбой — artifacts[] со status='degraded'/'failed'/'skipped', остальные артефакты живут (UX §8.4).
 * 10. snapshot.resolveState(sealed) → state; собрать ReleaseReport.
 *
 * @throws Никогда: любой сбой — строка ReleaseReport (PL §3.6 правило 1).
 */
async function publish(request, deps) {
  // ЗАГЛУШКА. Реализация обязана пройти шаги 1–10 из @remarks и вернуть полный отчёт.
  // Сейчас возвращается валидный blocked-отчёт: тип проверяем, порядок шагов зафиксирован,
  // но ни один модуль не вызван.
  const now = deps.clock.now();
  return blockedReleaseReport({
    releaseId: `rel_stub_${request.orderId}`,
    mode: 'publish',
    orderId: request.orderId,
    snapshotId: null,
    code: 'E-NOT-IMPLEMENTED',
    detail: 'publish: заглушка; порядок шагов — в @remarks, отчёт — ReleaseReport.',
    now,
  });
}

/**
 * Предпросмотр выпуска: что войдёт в снимок и чего не хватает. Ничего не пишет.
 *
 * @param {ReleasePreviewRequest} request
 * @param {ReleaseDeps} deps
 * @returns {Promise<ReleaseReport>}
 *
 * @remarks
 *  1. document.flush(orderId). null → artifacts[0] validate failed, result='blocked'.
 *  2. versions.current(); rules.load(...). null → artifacts[0] validate failed, E-RULES-MISSING.
 *  3. validate.applyDefaults + unfold по включённым: stages validate/drawings/bom считаются;
 *     E-GEOMETRY → validate failed (UX §8.4 «Выпуск невозможен»).
 *  4. Этапы 4–7 (estimate, render, documents, export) не запускаются: status='pending' (UX §8.1).
 *  5. storage.headSnapshot(orderId): snapshotVersion = head+1 или 1. Ни одной записи.
 *
 * @throws Никогда: сбой — artifacts[]/warnings[], не исключение (PL §3.6).
 */
async function preview(request, deps) {
  // ЗАГЛУШКА. Реализация обязана пройти шаги 1–5 из @remarks без записи.
  // Ниже — валидная форма отчёта: этапы 1–3 не выполнены (заглушка), 4–7 = pending.
  const now = deps.clock.now();
  /** @type {ReleaseArtifact[]} */
  const artifacts = [
    {
      step: 'validate',
      kind: 'validation',
      productId: null,
      package: null,
      status: 'failed',
      ref: null,
      rev: null,
      contentHash: null,
      code: 'E-NOT-IMPLEMENTED',
      reasons: ['E-NOT-IMPLEMENTED'],
      detail: 'preview: заглушка; порядок шагов — в @remarks.',
    },
    {
      step: 'drawings',
      kind: 'drawing',
      productId: null,
      package: null,
      status: 'skipped',
      ref: null,
      rev: null,
      contentHash: null,
      code: null,
      reasons: [],
      detail: 'Не запускался: этап validate не завершён.',
    },
    {
      step: 'bom',
      kind: 'bom',
      productId: null,
      package: null,
      status: 'skipped',
      ref: null,
      rev: null,
      contentHash: null,
      code: null,
      reasons: [],
      detail: 'Не запускался: этап validate не завершён.',
    },
    {
      step: 'estimate',
      kind: 'estimate',
      productId: null,
      package: null,
      status: 'pending',
      ref: null,
      rev: null,
      contentHash: null,
      code: null,
      reasons: [],
      detail: 'Ожидание: выполняется после seal.',
    },
    {
      step: 'render',
      kind: 'render',
      productId: null,
      package: null,
      status: 'pending',
      ref: null,
      rev: null,
      contentHash: null,
      code: null,
      reasons: [],
      detail: 'Ожидание: выполняется после seal.',
    },
    {
      step: 'documents',
      kind: 'documentSet',
      productId: null,
      package: null,
      status: 'pending',
      ref: null,
      rev: null,
      contentHash: null,
      code: null,
      reasons: [],
      detail: 'Ожидание: выполняется после сметы.',
    },
    {
      step: 'export',
      kind: 'spec',
      productId: null,
      package: null,
      status: 'pending',
      ref: null,
      rev: null,
      contentHash: null,
      code: null,
      reasons: [],
      detail: 'Ожидание: выполняется после seal.',
    },
  ];
  return {
    schemaVersion: RELEASE_SCHEMA_VERSION,
    releaseId: `rel_preview_${request.orderId}`,
    mode: 'preview',
    orderId: request.orderId,
    result: 'blocked',
    productTotal: 0,
    includedProductIds: [],
    snapshotId: null,
    snapshotVersion: null,
    snapshotHash: null,
    state: null,
    excluded: [],
    estimate: null,
    artifacts,
    appliedDefaults: [],
    unresolved: [],
    warnings: [],
    startedAt: now,
    finishedAt: now,
  };
}

/**
 * Пересчёт по запечатанному снимку: новая смета и зависимые документы, body снимка не меняется.
 *
 * @param {ReleaseRecalculateRequest} request
 * @param {ReleaseDeps} deps
 * @returns {Promise<ReleaseReport>}
 *
 * @remarks
 *  1. storage.getSnapshot(snapshotId). null → E-NO-SNAPSHOT, result='blocked'.
 *  2. snapshot.resolveState(snapshot). broken/void → result='blocked': печатать нельзя (UX §10.3).
 *  3. По каждому productRef — storage.getProduct(id, rev), ровно запиненная ревизия, не head.
 *     Это делает пересчёт воспроизводимым: C6/C9 — чистые функции (C6-контракт §7).
 *  4. rules.load(snapshot.body.versions.calcRulesVersion); bom.build на каждую модель.
 *  5. estimate.calculate(snapshot, boms) → новый estimateRev; putEstimate + attachEstimate.
 *     snapshotId и snapshotHash не меняются: estimateRef вне body (R2 §1.4).
 *  6. docs.build с новой сметой; export/bazis и export/blender не пересчитываются —
 *     Spec v1 и Scene v1 от цены не зависят.
 *  7. resolveState повторно; ReleaseReport.mode='recalculate'.
 *
 * @throws Никогда: сбой — строка ReleaseReport (PL §3.6 правило 1).
 */
async function recalculate(request, deps) {
  // ЗАГЛУШКА. Реализация обязана пройти шаги 1–7 из @remarks; seal не повторяется.
  const now = deps.clock.now();
  return blockedReleaseReport({
    releaseId: `rel_stub_${request.snapshotId}`,
    mode: 'recalculate',
    orderId: request.orderId,
    snapshotId: null,
    code: 'E-NOT-IMPLEMENTED',
    detail: 'recalculate: заглушка; порядок шагов — в @remarks; запрошен ' + request.snapshotId + '.',
    now,
  });
}

/* ═══════════════════════════════ внутреннее ═══════════════════════════════ */

/**
 * Собрать валидный blocked-отчёт: один артефакт с причиной, без исключения.
 * Внутренняя функция: наружу не экспортируется (правило мержа 5).
 *
 * @param {Object} input
 * @param {string} input.releaseId
 * @param {'publish'|'recalculate'} input.mode
 * @param {string} input.orderId
 * @param {string|null} input.snapshotId
 * @param {string} input.code
 * @param {string} input.detail
 * @param {string} input.now
 * @returns {ReleaseReport}
 */
function blockedReleaseReport(input) {
  /** @type {ReleaseArtifactStep} */
  const step = input.mode === 'publish' ? 'validate' : 'estimate';
  /** @type {ReleaseArtifactKind} */
  const kind = input.mode === 'publish' ? 'validation' : 'estimate';
  return {
    schemaVersion: RELEASE_SCHEMA_VERSION,
    releaseId: input.releaseId,
    mode: input.mode,
    orderId: input.orderId,
    result: 'blocked',
    productTotal: 0,
    includedProductIds: [],
    snapshotId: input.snapshotId,
    snapshotVersion: null,
    snapshotHash: null,
    state: null,
    excluded: [],
    estimate: null,
    artifacts: [{
      step,
      kind,
      productId: null,
      package: null,
      status: 'failed',
      ref: null,
      rev: null,
      contentHash: null,
      code: input.code,
      reasons: [input.code],
      detail: input.detail,
    }],
    appliedDefaults: [],
    unresolved: [],
    warnings: [],
    startedAt: input.now,
    finishedAt: input.now,
  };
}

// Экспорт для Node (стенд, contract-check). В браузере module нет — строка не выполняется.
// blockedReleaseReport намеренно не экспортируется (правило мержа 5).
// @ts-ignore — module объявлен средой Node, а не нашим кодом
if (typeof module !== 'undefined') module.exports = { publish, preview, recalculate, RELEASE_STAGES, SEAL_AFTER_STAGE };
