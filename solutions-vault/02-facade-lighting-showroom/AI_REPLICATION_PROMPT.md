# Промпт для ИИ-агента: воссоздание выставочного зала фрезеровок и освещения (1-в-1)

Скопируй и отправь текст ниже любому ИИ-агенту (вместе со скриншотом `./screenshots/facade-lighting-showroom.png`), чтобы он воспроизвёл «Шоурум света и фрезеровок» точно в таком же виде и с такой же физикой.

---

```text
Задача: Реализуй полноэкранное модальное окно «Выставочный зал фрезеровок и освещения» (FacadeShowroomModal.tsx) в тёмной студийной эстетике с интерактивной 3D-комнатой на Three.js, 4 физически разными сценариями светильников, плавной регулировкой яркости и цветовой температуры в Кельвинах (2200K–7500K), кинематикой выдвижения выбранного фасада со стены на центральный подиум, SVG-сечением профиля и живым расчётом стоимости.

Стек: React + TypeScript + Tailwind CSS + Three.js (OrbitControls, RoomEnvironment, RectAreaLightUniformsLib) + lucide-react.

======================================================================
1. ВИЗУАЛЬНАЯ СТРУКТУРА ОКНА (3 КОЛОНКИ, DARK STUDIO)
======================================================================
- Оверлей: `fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-5`.
- Каркас модалки: `flex h-[92vh] w-full max-w-[1440px] flex-col rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl overflow-hidden text-slate-100`.
1. Шапка (`bg-slate-950 border-b border-slate-800 px-5 py-3 flex items-center justify-between`):
   - Слева бейдж `h-9 w-9 rounded-xl bg-teal-500/15 border border-teal-500/30 text-teal-400` с иконкой `Lightbulb`.
   - Заголовок: «Выставочный зал фрезеровок и освещения», подзаголовок: «Кликните на фасад на стене, чтобы выдвинуть его в центр и изучить профиль под разным светом».
   - Справа кнопка `X`.
2. Левая панель (`w-full lg:w-76 shrink-0 border-r border-slate-800 bg-slate-900 p-4 space-y-4 overflow-y-auto`):
   - Блок «ТИП СВЕТИЛЬНИКОВ» (иконка `LampCeiling`): 4 вертикальные карточки (`rounded-xl px-3 py-2 border`), активная `border-teal-500 bg-teal-500/15 text-white` с галочкой `Check`:
     1) `track-spots`: «Трековые софиты» / «Направленный свет сверху, чёткие тени фрезы»
     2) `grazing-raking`: «Скользящий боковой» / «Подчёркивает V-пазы и фаски под острым углом»
     3) `studio-softbox`: «Студийный софтбокс» / «Широкие софтбоксы, точная оценка цвета и блеска»
     4) `evening-gallery`: «Вечерняя галерея» / «Тёмный зал, драматичный акцент на центр»
   - Блок «Яркость светильников» (иконка `Sun text-amber-400`):
     - Справа бейдж `{Math.round(lightIntensity * 100)}%` (`font-mono text-teal-300 bg-slate-800 px-2 py-0.5 rounded`).
     - `<input type="range" min="0.2" max="2.5" step="0.05" className="w-full accent-teal-400" />` + подписи `20% / 125% / 250%`.
   - Блок «Температура света» (иконка `Thermometer text-orange-400`):
     - Справа бейдж с цветной точкой `kelvinPreviewHex` и значением `{colorTempK} K`.
     - Полоска градиента над ползунком: `linear-gradient(90deg, #ff932c 0%, #ffd2a1 30%, #fff4e8 55%, #e5efff 80%, #b5d4ff 100%)`.
     - `<input type="range" min="2200" max="7500" step="100" className="w-full accent-amber-400" />`.
     - Текстовый статус `getKelvinBadge(colorTempK)` и 4 быстрые кнопки в 4 колонки: `2700K`, `3500K`, `4500K`, `6000K` (подсветка активной: `border-amber-400/70 bg-amber-500/20 text-amber-200`).
   - Блок «ПОКРЫТИЕ / ДЕКОР» (иконка `Sparkles`): 6 квадратных свотчей `grid-cols-6 gap-1.5` (`h-8 rounded-lg border-2`, активный `scale-105 border-teal-400 ring-2 ring-teal-500/40`) + название выбранного декора.
   - Кнопки осмотра: ряд из `Авто-вращение` (`RotateCw`) + `Сброс` (`RotateCcw`), и кнопка на всю ширину `Показать линии рёбер (CAD)` (`Eye`).
3. Центральный 3D-вьюпорт (`relative flex-1 bg-slate-950`):
   - Плавающая плашка в левом верхнем углу (`bg-slate-900/90 border border-slate-700/80 rounded-xl px-3.5 py-2`):
     «Образец в центре: {activeProfile.shortName} • {colorTempK}K / {Math.round(lightIntensity * 100)}%» и подсказка по взаимодействию.
4. Правая панель (`w-full lg:w-84 shrink-0 border-l border-slate-800 bg-slate-900 p-4 flex flex-col justify-between overflow-y-auto space-y-4`):
   - «ОБРАЗЦЫ НА СТЕНЕ (N)»: сетка 2×N кнопок по профилям (`shortName` + цена `+N ₽/м²` / `Базовая`).
   - Карточка «ВЫБРАННЫЙ ФАСАД» (`bg-slate-950/60 border-slate-800 rounded-xl p-3.5`): название, описание, компонент `<ProfileSectionSvg profile={activeProfile} />` (чертит полигон по координатам `profile.rings` на тёмном фоне `bg-slate-900` бирюзовым цветом `#2dd4bf`/`#5eead4` с подписями толщины, ширины рамки и филёнки), карточки `Толщина плиты`, `Ширина рамки`, `Материал отделки`.
   - Карточка «СТОИМОСТЬ ФАСАДА» (`rounded-xl border-teal-500/30 bg-teal-950/25 p-3.5`): основа/м², надбавка за фрезеровку, «Итого за 1 м²», плюс вложенный блок с ценой типового фасада `716×396 мм` и выделенного модуля (если передан).
   - Нижний блок CTA: чекбокс «Также заменить текстуру фасада на ...» + бирюзовая кнопка `bg-teal-600 hover:bg-teal-500 rounded-xl` («Заменить геометрию на «...»») и вторичная кнопка («Применить ко всем модулям проекта»).

======================================================================
2. АРХИТЕКТУРА THREE.JS-СЦЕНЫ И СВЕТОВОЙ УСТАНОВКИ
======================================================================
ВАЖНО: Создавай `WebGLRenderer` ОДИН раз при `open === true`. Все слайдеры и переключатели пиши в `useRef` и вызов `requestRender()` — НЕ пересоздавай сцену при смене настроек.

1. Среда и камера:
   - `ACESFilmicToneMapping`, `toneMappingExposure = 1.08`, `SRGBColorSpace`, `PCFSoftShadowMap`, `RoomEnvironment` через `PMREMGenerator` -> `scene.environment`.
   - `PerspectiveCamera(40)` на `(0, 1.38, 3.05)`, target `(0, 1.22, 0.35)`, `OrbitControls` с `enableDamping = true`.
   - Детект софтварного WebGL (`SwiftShader|llvmpipe|softpipe`): при нём отключай тени, `RectAreaLight` и ставь pacing через `gl.fenceSync` в `afterDraw()`.
2. Геометрия зала шоурума:
   - Пол `PlaneGeometry(14, 14)`, центральный подиум `CylinderGeometry(0.46, 0.49, 0.014)` + бирюзовое кольцо `RingGeometry(0.46, 0.485, 64)` в точке `(0, 0.008, 0.72)` + радиальный градиент контактной тени на `CanvasTexture`.
   - Задняя и боковые стены (`BoxGeometry`), плинтус, потолок.
   - Потолочные трековые шины (`z = -0.35` и `z = 1.15`, `y = 2.72`) с 4 составными софитами (`stem` + ориентированный через `lookAt` `barrel` + светящаяся линза `lensMat`), плюс 2 потолочные панели софтбоксов (`softboxGroup` с `softboxDiffuserMat`).
3. 5-компонентная световая установка:
   - `HemisphereLight` (заполнение)
   - `centerSpot = SpotLight(..., 2048x2048 shadow)` на `(0.45, 2.6, 1.55)` -> `(0, 1.24, 0.72)`
   - `wallSpotLeft`, `wallSpotRight = SpotLight` на стену с образцами
   - `rakingLight = DirectionalLight(..., 2048x2048 shadow)` сбоку `(3.2, 1.55, 0.95)` -> `(0, 1.24, 0.72)`
   - `rimLight = DirectionalLight` контровый сзади-сбоку `(-1.8, 2.2, -0.5)`
   - `rectLeft`, `rectRight = RectAreaLight` (`RectAreaLightUniformsLib.init()` при `!isSoftwareGl`)
4. Перевод Кельвина (`kelvinToColor(kelvin, out)`):
   - Используй формулу Таннера Хелланда (1800..10000K -> RGB 0..1 в `THREE.SRGBColorSpace`).
   - Основным светильникам присваивай чистый `kelvinColor`; `hemiLight.color` = `0xdbeafe` lerp `kelvinColor` 0.25; `rimLight.color` = `0x93c5fd` lerp `kelvinColor` 0.2.
5. Плавная интерполяция (`roomState` + `THREE.MathUtils.damp(..., lambda = 9, dt)`):
   - Для каждого из 4 режимов `LuminaireType` задаются целевые цвета `bg`, `wall`, `floor` и целевые интенсивности `envIntensity`, `hemi`, `centerSpot`, `wallSpot`, `raking`, `rect`, `rim`, `softboxEmissive` (умноженные на `lightIntensity`).
   - В `stepAndRender()` все параметры плавно демпфируются к целям; пока дельта выше порога, цикл сам запрашивает следующий кадр, а в покое полностью останавливается.
6. Кинематика выдвижения фасадов и Raycasting:
   - Для каждого профиля на стене создай стационарный слот (`wallSlot` с рамкой `slotGlowMat`) и подвижную группу фасада (`wallPos` -> `centerPos = (0, 1.24, 0.72)`, `scale: 1.0 -> 1.12`).
   - В цикле `damp` позицию/масштаб/поворот каждого фасада и `slotGlowMat.emissiveIntensity` (`0.38` у активного слота).
   - `onPointerDown` по центральному активному фасаду отключает `controls.enabled` и вращает `inspectRotTargetRef` (`x` ограничен `[-1.15, 1.15]`).
   - Чистый клик (`dist < 6px`) по фасаду на стене делает его активным и выдвигает на центр.
```
