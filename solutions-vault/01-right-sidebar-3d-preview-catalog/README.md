# Решение №01: Правая боковая панель библиотеки с 3D-превью и детальными 3D-модалками

Зафиксированное эталонное решение из **Pro_Studio_100** (`RightSidebar` + `ModulePreviewModal` + `MillingPreviewModal`).  
Обеспечивает каталог мебели, деталей, проёмов, фрезеровок и текстур с мгновенной генерацией студийных 3D-миниатюр, полноэкранным 3D-осмотром с вращением, сечением фрезы и надёжным Drag-and-Drop прямо на 3D-сцену.

---

## 1. Визуальные скриншоты решения

### 1.1. Вкладка «Мебель» и свёрнутый режим панели
![Правая панель — вкладка Мебель и свёрнутый режим](./screenshots/01-right-sidebar-furniture-tab.svg)

### 1.2. Вкладки «Фрезеровки» и «Текстуры»
![Правая панель — Фрезеровки и Текстуры](./screenshots/02-right-sidebar-millings-and-materials.svg)

### 1.3. Модальное окно детального 3D-осмотра модуля (`ModulePreviewModal`)
![Модалка 3D-осмотра модуля](./screenshots/03-module-preview-modal.svg)

### 1.4. Модальное окно детального 3D-осмотра фрезеровки (`MillingPreviewModal`)
![Модалка 3D-осмотра фрезеровки](./screenshots/04-milling-preview-modal.svg)

---

## 2. Состав сохранённых файлов (`code/`)

| Файл в `code/` | Исходный путь в проекте | Назначение |
|---|---|---|
| [`RightSidebar.tsx`](./code/RightSidebar.tsx) | `src/components/RightSidebar.tsx` | Правая панель библиотеки: сворачивание, 5 табов, поиск, фильтры, карточки с 3D-превью и DnD |
| [`ModulePreviewModal.tsx`](./code/ModulePreviewModal.tsx) | `src/components/ModulePreviewModal.tsx` | Offscreen-рендер 3D-миниатюр модулей (`getModuleThumbnails`) + модалка 3D-осмотра модуля |
| [`MillingPreviewModal.tsx`](./code/MillingPreviewModal.tsx) | `src/components/MillingPreviewModal.tsx` | Offscreen-рендер 3D-миниатюр фрезеровок (`getMillingThumbnails`) + SVG-сечение + модалка 3D-осмотра фрезеровки |
| [`facadeProfiles.ts`](./code/facadeProfiles.ts) | `src/data/facadeProfiles.ts` | Описание профилей фрезеровки (кольца `rings: { d, h }[]`, толщина, ширина рамки, доплата) |
| [`types.extract.ts`](./code/types.extract.ts) | `src/types/furniture.ts` | Выжимка TypeScript-интерфейсов, от которых зависит панель |
| [`integration-host-snippet.tsx`](./code/integration-host-snippet.tsx) | `src/App.tsx`, `src/components/SceneViewport.tsx` | Контракт подключения к приложению и приёмник Drag-and-Drop на 3D-сцене |

---

## 3. Архитектура и логика работы

### 3.1. Общая структура правой панели (`RightSidebar.tsx`)
Панель работает в двух состояниях (`collapsed: boolean`):
1. **Свёрнутое состояние (`collapsed === true`)**:
   - Узкая вертикальная полоска слева от края экрана (`flex flex-col items-center border-l border-slate-200 bg-white py-2 px-1`).
   - Одна кнопка с иконкой `PanelRightOpen` (`16×16px`), разворачивающая панель обратно.
2. **Развёрнутое состояние (`collapsed === false`)**:
   - Фиксированная ширина `w-[336px] shrink-0`, белый фон `bg-white`, левая граница `border-l border-slate-200`, `z-20`.
   - Вертикальный flex-контейнер из 4 зон:
     1. **Шапка панели** (`bg-slate-50/70 border-b border-slate-100 px-3 py-1.5`): заголовок `БИБЛИОТЕКА` (`text-[11px] font-semibold uppercase tracking-wide text-slate-500`) и кнопка «Свернуть» (`PanelRightClose`).
     2. **Полоса вкладок** (`rounded-md bg-slate-100 p-0.5`, 5 равношироких `flex-1` кнопок без горизонтального скролла):
        - `furniture` — **Мебель**
        - `parts` — **Детали**
        - `room` — **Проёмы**
        - `millings` — **Фрезеровки**
        - `materials` — **Текстуры**
     3. **Блок поиска и контекстных фильтров** (`border-b border-slate-100 p-2.5`):
        - Строка поиска с иконкой `Search` слева и динамическим `placeholder` под активную вкладку.
        - На вкладке `furniture` — ряд кнопок-чипов категорий: `Все`, `Низ` (`kitchen-base`), `Верх` (`kitchen-wall`), `Шкафы` (`tall-wardrobe`), `Корпус` (`living-cabinet`).
        - На вкладке `materials` — переключатель слота назначения по клику (`materialSlot`): `Фасад` (`front`) | `Корпус` (`body`) | `Столеш.` (`top`).
     4. **Прокручиваемый список карточек** (`cad-scroll flex-1 overflow-y-auto p-2.5`):
        - Кастомный тонкий скроллбар `.cad-scroll` (`6px`, цвет `#cbd5e1` / `#94a3b8`).

### 3.2. Поведение карточек на каждой вкладке
- **`furniture` и `parts`**:
  - Карточка (`rounded-lg border border-slate-200 bg-white p-2 hover:border-blue-400 hover:bg-blue-50/30`):
    - Слева: контейнер `h-16 w-14` (`56×64px`), внутри `<img src={thumbUrl} draggable={false} className="h-full w-full object-cover pointer-events-none" />` либо fallback `<ModuleThumbnail />`. В правом нижнем углу — мини-бейдж `ZoomIn` (`h-4 w-4 bg-slate-900/70`, при hover `bg-blue-600`).
    - В центре (`min-w-0 flex-1`): название (`truncate text-xs font-semibold`), 2 строки описания (`line-clamp-2 text-[11px]`), строка размеров моноширинным шрифтом (`font-mono-num text-blue-700`: `W×H×D`) и подсказка «Увеличить».
    - Справа: кнопка `+` (`h-7 w-7`), вызывает `e.stopPropagation()` и `onAddModule(tpl.id)`.
    - **Клик по карточке**: открывает `ModulePreviewModal` (`setInspectedModule(tpl)`).
    - **Перетаскивание (`onDragStart`)**: пишет `tpl.id` в `application/x-pro100-template` и `window.__pro100DragTpl`.
- **`millings`**:
  - Карточка с акцентом в бирюзовом тоне (`hover:border-teal-500 hover:bg-teal-50/40`):
    - Превью `56×64px` из `millingThumbnails[item.id]` (или `<MillingFallbackSvg />`) + бейдж `ZoomIn`.
    - Метаданные: `{item.thicknessMm} мм` + `· рамка {item.frameWidthMm} мм` (цвет `text-teal-700`).
    - Кнопка `✓` (`Check`): вызывает `e.stopPropagation()` и `onApplyMilling(item.id, e.shiftKey || !hasSelectedModuleWithFacades)`.
    - **Клик по карточке**: открывает `MillingPreviewModal` (`setInspectedMilling(item)`).
    - **Перетаскивание**: пишет `item.id` в `application/x-pro100-milling` и `window.__pro100DragMilling`.
- **`room`**:
  - Карточка с акцентом `emerald` (`hover:border-emerald-500 hover:bg-emerald-50/30`), векторная миниатюра `<FeatureThumbnail />` (`40×40px`), габариты в мм и кнопка `+` (`onAddFeature(feat.id)`).
  - Перетаскивание пишет `feat.id` в `application/x-pro100-feature` и `window.__pro100DragFeat`.
- **`materials`**:
  - Карточка со свотчем `h-9 w-9`: для `wood` генерируется CSS `repeating-linear-gradient`, для `stone` — `linear-gradient(135deg, ...)`, для прочих — сплошной цвет.
  - Отображает категорию и цену `formatCurrency(price)/м²`.
  - Клик назначает материал в `materialSlot` (`e.shiftKey` — на весь проект).
  - Перетаскивание пишет `mat.id` в `application/x-pro100-material` и `window.__pro100DragMat`.

---

## 4. Справочник переменных, состояний и функций

### 4.1. `RightSidebar.tsx`

| Идентификатор | Тип / Сигнатура | Назначение |
|---|---|---|
| `RightSidebarProps` | interface | Контракт входных свойств: выделение (`selectedId`, `selectedType`, `selectedModuleName`, `hasSelectedModuleWithFacades`), прайс (`priceConfig`), коллбеки (`onAddModule`, `onAddFeature`, `onApplyMaterial`, `onApplyMilling`) |
| `collapsed` | `useState<boolean>(false)` | Переключатель свёрнутого/развёрнутого состояния панели |
| `activeTab` | `useState<'furniture' \| 'parts' \| 'room' \| 'millings' \| 'materials'>('furniture')` | Текущая активная вкладка библиотеки |
| `categoryFilter` | `useState<'all' \| ModuleCategory>('all')` | Фильтр категорий на вкладке «Мебель» |
| `search` | `useState<string>('')` | Строка поиска, общая для всех вкладок |
| `materialSlot` | `useState<'front' \| 'body' \| 'top'>('front')` | Куда назначать декор при клике (фасад / корпус / столешница) |
| `inspectedMilling` | `useState<MillingCatalogItem \| null>(null)` | Фрезеровка, открытая в модалке `MillingPreviewModal` |
| `inspectedModule` | `useState<ModuleTemplate \| null>(null)` | Модуль, открытый в модалке `ModulePreviewModal` |
| `millingThumbnails` | `useMemo(() => getMillingThumbnails(), [])` | Однократно запечённый словарь DataURL-превью фрезеровок |
| `moduleThumbnails` | `useMemo(() => getModuleThumbnails(), [])` | Однократно запечённый словарь DataURL-превью модулей |
| `filteredTemplates` | `useMemo` | Фильтрация `MODULE_TEMPLATES` по `activeTab` (`parts` vs `furniture`), `categoryFilter` и `search` |
| `filteredFeatures` | `useMemo` | Фильтрация `ROOM_FEATURE_TEMPLATES` по `search` |
| `filteredMaterials` | `useMemo` | Фильтрация `MATERIALS` по `search` |
| `filteredMillings` | `useMemo` | Фильтрация `MILLING_CATALOG_ITEMS` по `search` |
| `clearDragGlobals()` | `() => void` | Очищает все 4 глобальные переменные `window.__pro100Drag*` перед/после DnD |
| `ModuleThumbnail` | `React.FC<{ tpl }>` | Fallback SVG-иконка модуля на случай отсутствия WebGL |
| `MillingFallbackSvg` | `React.FC<{ item }>` | Fallback SVG-иконка фрезеровки |
| `FeatureThumbnail` | `React.FC<{ tpl }>` | Векторная 48×48 миниатюра окна, двери, радиатора, труб, вентиляции, розетки, колонны |

### 4.2. `ModulePreviewModal.tsx`

| Идентификатор | Тип / Сигнатура | Назначение |
|---|---|---|
| `cachedModuleThumbnails` | `Record<string, string> \| null` | Модульный кэш DataURL-картинок (предотвращает повторный рендер WebGL при переоткрытии панели) |
| `templateToPreviewModule(tpl, frontStyleOverride?, frontProfileIdOverride?)` | helper | Преобразует шаблон каталога `ModuleTemplate` в полноценный `SceneModule` с толщиной корпуса `16 мм` и дефолтной фрезеровкой `'fiesta-classic'` |
| `getModuleThumbnails()` | `() => Record<string, string>` | Создаёт временный offscreen `WebGLRenderer` (`180×180`, фон `#f1f5f9`, `PerspectiveCamera(28)`, 3-точечный свет Ambient + Key + Fill + Rim), поочерёдно рендерит каждый модуль из `MODULE_TEMPLATES`, вычисляет `Box3` для авто-центрирования, снимает `toDataURL('image/png')` и освобождает геометрию |
| `mountRef` | `useRef<HTMLDivElement>(null)` | DOM-контейнер для интерактивного WebGL canvas |
| `previewProfile` | `useState<string>('fiesta-classic')` | Выбранный в модалке профиль фрезеровки для предпросмотра (`'flat'` или ID из `FACADE_PROFILES`) |
| `showEdges` | `useState<boolean>(true)` | Переключатель режима «Контуры»: `'textured'` (с рёбрами) против `'realistic'` (без линий рёбер) |
| `rakingLight` | `useState<boolean>(true)` | Переключатель «Рельеф»: косой ключевой свет `(-2.4, 3.2, 1.8)` с интенсивностью `1.75` vs мягкий фронтальный свет `(1.4, 3.2, 2.6)` `1.25` |
| `supportsMilling` | `useMemo<boolean>` | Показывать ли блок выбора фрезеровки (`doorCount > 0 \|\| drawerCount > 0`, исключая `wardrobe-sliding` и `wall-glass`) |
| Three.js Studio Setup (`useEffect`) | `WebGLRenderer + PMREMGenerator + RoomEnvironment + OrbitControls` | Настраивает `ACESFilmicToneMapping`, `PCFSoftShadowMap`, `RoomEnvironment` (интенсивность `0.55`), круглый подиум `CircleGeometry` + `GridHelper`, авто-дистанцию камеры `fitDist`, плавное демпфирование `OrbitControls` (`dampingFactor: 0.07`), `requestAnimationFrame` цикл и полный cleanup (`dispose()`) |

### 4.3. `MillingPreviewModal.tsx`

| Идентификатор | Тип / Сигнатура | Назначение |
|---|---|---|
| `MillingCatalogItem` | interface | Унифицированная запись каталога фрезеровок (включая синтетический пункт `'flat'` — «Гладкий фасад 18мм») |
| `MILLING_CATALOG_ITEMS` | `MillingCatalogItem[]` | Объединяет `FACADE_PROFILES` и вариант `'flat'` |
| `cachedThumbnails` | `Record<string, string> \| null` | Кэш DataURL-превью фрезеровок (`180×216`) |
| `getMillingThumbnails()` | `() => Record<string, string>` | Offscreen-рендер двери `400×520 мм` под углом `camera.position.set(0.28, 0.14, 1.02)` с косым светом `(-1.8, 1.9, 1.35)` и контурными рёбрами `EdgesGeometry(geo, 12)` |
| `MillingCrossSectionSvg` | `React.FC<{ item, className? }>` | Генерирует технический SVG-график поперечного сечения фрезы по массиву `item.profile.rings` (`d`, `h`) |
| `finishId` | `useState<string>('mdf-white')` | Пробный цвет/материал фасада в 3D-осмотре (5 быстрых круглых свотчей) |
| `rakingLight` | `useState<boolean>(true)` | Переключатель бокового рельефного света (`1.9` под острым углом) против мягкого студийного (`1.35`) |

---

## 5. Визуальные токены и дизайн-система

- **Шрифты**:
  - Основной UI: `Plus Jakarta Sans` (`--font-sans`)
  - Числа, габариты и цены: `JetBrains Mono` через класс `.font-mono-num` (`font-variant-numeric: tabular-nums`)
- **Палитра**:
  - Фон панели и карточек: `#ffffff` (`bg-white`), шапка панели `#f8fafc` (`bg-slate-50/70`), табы/превью `#f1f5f9` (`bg-slate-100`), границы `#e2e8f0` (`border-slate-200`)
  - Фон 3D-сцены превью в модалках: `#eef2f6`, пол подиума `#e2e8f0`, сетка `#cbd5e1` / `#dbe2ec`
  - Шапка модальных окон: `#0f172a` (`bg-slate-900 text-white`)
  - Акцент «Мебель / Текстуры»: Blue (`#2563eb` / `#1d4ed8`)
  - Акцент «Фрезеровки»: Teal (`#0f766e` / `#0d9488`)
  - Акцент «Проёмы»: Emerald (`#059669`)
  - Акцент «Рельефный свет»: Amber (`#fcd34d` / `#fffbeb` / `#78350f`)
- **Геометрия и скругления**:
  - Панель: `w-[336px]`, карточки `rounded-lg p-2 gap-2.5`, превью `h-16 w-14 rounded-md`, кнопки действий `h-7 w-7 rounded-md`
  - Модальные окна: `max-w-4xl rounded-2xl shadow-2xl`, сетка `grid-cols-1 md:grid-cols-3`, 3D-область `md:col-span-2 min-h-[340px]`, инфо-панель `bg-slate-50 p-4`

---

## 6. Важные технические приёмы (чтобы фича работала безупречно)
1. **`draggable={false}` + `pointer-events-none` на `<img>` миниатюр** — иначе браузер перетаскивает призрак самой PNG-картинки вместо карточки с `dataTransfer.setData(...)`.
2. **Двойной канал Drag-and-Drop (`dataTransfer` + `window.__pro100Drag*`)** — в событии `dragOver` браузеры (особенно в iframe) скрывают содержимое `dataTransfer.getData()`, разрешая видеть только `types`. Дублирование ID в `window` позволяет 3D-сцене показывать точный призрак модуля (`ghostMesh`) и подсказку «Модуль → Фасад/Корпус/Столешница» ещё *до* отпускания кнопки мыши.
3. **Одноразовый offscreen `WebGLRenderer` + кэш** — все миниатюры пекутся один раз при первом монтировании в едином WebGL-контексте, который сразу освобождается (`renderer.dispose()`). Это исключает превышение лимита браузера на количество активных WebGL-контекстов.
4. **Безопасный `dispose()` в модалках** — при очистке общих закэшированных геометрий (`obj.userData?.isSharedGeo`) они НЕ уничтожаются, чтобы не сломать кэш основной 3D-сцены.
