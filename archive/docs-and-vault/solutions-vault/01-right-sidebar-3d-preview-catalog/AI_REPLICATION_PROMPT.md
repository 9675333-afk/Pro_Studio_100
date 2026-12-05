# Промпт для ИИ-агента: воссоздание правой панели библиотеки с 3D-превью и детальными модалками (1-в-1)

Скопируй и отправь текст ниже любому ИИ-агенту (вместе со скриншотами из папки `screenshots/` или без них), чтобы он воспроизвёл эту фичу точно в таком же виде в другом проекте.

---

```text
Задача: Реализуй правую боковую панель библиотеки (каталог мебели, деталей, проёмов, фрезеровок фасадов и текстур) с автоматическим offscreen 3D-рендером миниатюр, Drag-and-Drop на 3D-сцену и двумя интерактивными 3D-модалками детального осмотра (модуля и фрезеровки) в точности по следующей спецификации.

Стек: React + TypeScript + Tailwind CSS + Three.js (OrbitControls, RoomEnvironment) + lucide-react.

======================================================================
1. ВИЗУАЛЬНАЯ СТРУКТУРА И СТИЛИ ПРАВОЙ ПАНЕЛИ (RightSidebar.tsx)
======================================================================
1. Два состояния:
   - Свёрнутое (`collapsed = true`): узкая полоска `flex flex-col items-center border-l border-slate-200 bg-white py-2 px-1` с кнопкой `<PanelRightOpen className="h-4 w-4" />`.
   - Развёрнутое (`collapsed = false`): `<aside className="relative z-20 flex w-[336px] shrink-0 flex-col border-l border-slate-200 bg-white">`.
2. Верхняя шапка панели:
   - `flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-3 py-1.5`
   - Слева: `<span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Библиотека</span>`
   - Справа: кнопка «Свернуть» с иконкой `PanelRightClose`.
3. Полоса вкладок (5 вкладок в одну строку, `flex-1` без переполнения):
   - Контейнер: `border-b border-slate-200 px-2 py-1.5`, внутри `flex items-center justify-between gap-0.5 rounded-md bg-slate-100 p-0.5`.
   - Вкладки `activeTab`:
     - `'furniture'` -> «Мебель»
     - `'parts'` -> «Детали»
     - `'room'` -> «Проёмы»
     - `'millings'` -> «Фрезеровки»
     - `'materials'` -> «Текстуры»
   - Активная кнопка: `bg-white text-slate-900 shadow-xs`, неактивная: `text-slate-600 hover:text-slate-900`, `text-[11px] font-medium whitespace-nowrap`.
4. Блок поиска и фильтров (`border-b border-slate-100 p-2.5 flex flex-col gap-2`):
   - Поле поиска с иконкой `Search` слева (`pl-8`), с динамическим `placeholder`:
     - materials: `'Поиск декора или ЛДСП...'`
     - millings: `'Поиск фрезеровки фасада...'`
     - room: `'Окна, двери, коммуникации...'`
     - иначе: `'Поиск модуля в каталоге...'`
   - При `activeTab === 'furniture'` под поиском — чипы категорий: `Все`, `Низ` (`kitchen-base`), `Верх` (`kitchen-wall`), `Шкафы` (`tall-wardrobe`), `Корпус` (`living-cabinet`). Активный чип `bg-blue-600 text-white`, неактивный `bg-slate-100 text-slate-600`.
   - При `activeTab === 'materials'` под поиском — переключатель `materialSlot` («Клик назначит на:»): `Фасад` (`front`) | `Корпус` (`body`) | `Столеш.` (`top`).
5. Список карточек (`cad-scroll flex-1 overflow-y-auto p-2.5`):
   - На вкладках `furniture` и `parts`:
     - Карточка: `group flex cursor-grab active:cursor-grabbing items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2 hover:border-blue-400 hover:bg-blue-50/30 transition-colors`.
     - Слева превью-бокс `relative h-16 w-14 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100`: внутри 3D-миниатюра `<img src={thumbUrl} draggable={false} className="h-full w-full object-cover pointer-events-none" />` (или SVG-фоллбэк `<ModuleThumbnail />`), а в правом нижнем углу — бейдж `<ZoomIn className="h-2.5 w-2.5" />` размером `h-4 w-4 rounded bg-slate-900/70 text-white group-hover:bg-blue-600`.
     - В центре (`min-w-0 flex-1`): название `truncate text-xs font-semibold text-slate-900`, 2-строчное описание `line-clamp-2 text-[11px] leading-snug text-slate-500`, нижняя строка: размеры `{w}×{h}×{d}` (`font-mono-num font-medium text-blue-700`) и справа «Увеличить» (`text-[10px] text-slate-400 group-hover:text-blue-600`).
     - Справа кнопка `+` (`h-7 w-7 rounded-md border border-slate-200 bg-slate-50`): `e.stopPropagation(); onAddModule(tpl.id)`.
     - Клик по карточке открывает `ModulePreviewModal`.
   - На вкладке `millings`:
     - Акцент `teal` (`hover:border-teal-500 hover:bg-teal-50/40`), превью `h-16 w-14` из `getMillingThumbnails()` (или SVG-фоллбэк) + бейдж `ZoomIn`.
     - Под описанием: `{thicknessMm} мм` + `· рамка {frameWidthMm} мм` (`text-teal-700`).
     - Справа кнопка `✓` (`Check`), вызывающая `e.stopPropagation(); onApplyMilling(item.id, e.shiftKey || !hasSelectedModuleWithFacades)`.
     - Клик по карточке открывает `MillingPreviewModal`.
   - На вкладке `room`:
     - Акцент `emerald`, векторная иконка `FeatureThumbnail` (`h-10 w-10`), размеры `{w} × {h} × {d} мм`, кнопка `+` для `onAddFeature(feat.id)`.
   - На вкладке `materials`:
     - Свотч `h-9 w-9` (для `wood` — `repeating-linear-gradient`, для `stone` — `linear-gradient(135deg, ...)`, иначе `mat.color`), название, категория и цена `{formatCurrency(price)}/м²`. Клик: `onApplyMaterial(mat.id, materialSlot, e.shiftKey)`.

======================================================================
2. OFFSCREEN ГЕНЕРАТОР 3D-МИНИАТЮР (БЕЗ УТЕЧКИ WEBGL-КОНТЕКСТОВ)
======================================================================
Создай две кэширующие функции в модульных переменных (`cachedModuleThumbnails`, `cachedThumbnails`):
1. `getModuleThumbnails(): Record<string, string>`:
   - Создаёт ОДИН временный `WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })` размером `180×180`, `SRGBColorSpace`, `ACESFilmicToneMapping` (`exposure: 1.12`), фон `#f1f5f9`.
   - Камера `PerspectiveCamera(28, 1, 0.05, 30)`, 4 источника света: Ambient (`0.82`), Key (`0xfffaf0`, `1.55`, `(-2.2, 3.1, 2.4)`), Fill (`0xdbeafe`, `0.65`, `(2.4, 1.0, 1.6)`), Rim (`0xffffff`, `0.45`, `(0.5, 2.0, -2.5)`).
   - В цикле по всем шаблонам строит 3D-группу, вычисляет `Box3`, ставит камеру на `viewDir = (0.68, 0.42, 1.0).normalize()` с расстоянием `(maxDim * 0.68) / Math.tan(fovRad / 2) + maxDim * 0.35`, рендерит, сохраняет `renderer.domElement.toDataURL('image/png')`, удаляет группу и освобождает нешаренные геометрии (`!obj.userData?.isSharedGeo`). После цикла вызывает `renderer.dispose()`.
2. `getMillingThumbnails(): Record<string, string>`:
   - Аналогичный проход размером `180×216`, камера `(0.28, 0.14, 1.02)`, косой рельефный свет `(-1.8, 1.9, 1.35)` интенсивностью `1.75`, материал цвета `0xe2d9cc` + `EdgesGeometry(geo, 12)` для чёткой прорисовки V-пазов и фасок.

======================================================================
3. МОДАЛЬНЫЕ ОКНА ДЕТАЛЬНОГО 3D-ОСМОТРА
======================================================================
Общий каркас модалки:
- Оверлей `fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4` (клик закрывает, внутри `stopPropagation`).
- Контейнер: `w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl`.
- Тёмная шапка: `bg-slate-900 px-5 py-3.5 text-white` с иконкой, заголовком, подзаголовком-подсказкой и кнопкой `X`.
- Сетка тела: `grid grid-cols-1 md:grid-cols-3 min-h-[430px]`:
  - Левые 2/3 (`md:col-span-2 bg-slate-100`): интерактивная Three.js-сцена с `OrbitControls` (`enableDamping = true`), `PMREMGenerator` + `RoomEnvironment`, `PCFSoftShadowMap`, фоном `#eef2f6`, и полупрозрачной плашкой-подсказкой в левом нижнем углу (`bg-slate-900/75 text-white`).
  - Правая 1/3 (`bg-slate-50 p-4 border-l border-slate-200 flex flex-col justify-between`): характеристики + интерактивные кнопки просмотра + нижняя кнопка действия.

Отличия `ModulePreviewModal`:
- В 3D-сцене под модулем рендерится круглый подиум `CircleGeometry` (`#e2e8f0`) и `GridHelper`.
- Справа: описание, 3 карточки габаритов (`Ширина / Высота / Глубина` в мм), бейджи комплектации (двери, ящики, полки, столешница, мойка, духовка, штанга, цоколь), материалы корпуса и фасадов, переключатель профилей фрезеровки (`previewProfile`), две кнопки-тумблера `Рельеф` (`rakingLight`) и `Контуры` (`showEdges`), и CTA-кнопка «Добавить модуль в комнату».

Отличия `MillingPreviewModal`:
- В 3D-сцене фасад `450×720 мм` с контурами `EdgesGeometry(geo, 12)`.
- Справа: описание профиля, 2 карточки (`Толщина МДФ` / `Ширина рамки`), SVG-компонент `MillingCrossSectionSvg` (рисует профиль фрезы по координатам `rings: { d, h }[]`), 5 круглых кнопок выбора пробного цвета (`finishId`), кнопка-переключатель «Боковой рельефный свет (вкл) / Мягкий студийный свет», и кнопки «Применить к выделенному модулю» / «Применить ко всем фасадам проекта».

======================================================================
4. НАДЁЖНЫЙ DRAG-AND-DROP (С ОБХОДОМ ОГРАНИЧЕНИЙ IFRAME)
======================================================================
В `onDragStart` на карточках:
1. Вызывай `clearDragGlobals()`.
2. Устанавливай `e.dataTransfer.setData(mimeType, id)` и `e.dataTransfer.effectAllowed = 'copy'`.
3. Дублируй `id` в `window`:
   - `application/x-pro100-template` -> `window.__pro100DragTpl`
   - `application/x-pro100-feature` -> `window.__pro100DragFeat`
   - `application/x-pro100-material` -> `window.__pro100DragMat`
   - `application/x-pro100-milling` -> `window.__pro100DragMilling`
4. На `SceneViewport` в `onDragOver` проверяй и `e.dataTransfer.types`, и `window.__pro100Drag*` (чтобы показывать ghost-призрак модуля или tooltip-подсказку по raycast детали `partRole: 'body' | 'front' | 'top'`), а в `onDrop` применяй изменение и очищай `window.__pro100Drag*`.
```
