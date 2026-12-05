// @ts-check
/**
 * @file calc/estimate/index.js — смета по снимку и BOM
 * @status ready — Estimate NEW, поля §7 описаны, моки по контракту (PRO-lite_скелет.md §4)
 * @in     OrderSnapshot + EconomicsSettings
 * @out    Estimate
 * @depends —
 * @source PRO-lite_скелет.md §4; R2 §1.4 (смета — отдельный артефакт)
 * @todo   сверить поля Estimate с types-new.js перед первой реализацией
 *
 * API не зафиксирован: §4 даёт вход и выход, но не имена функций. Файл — паспорт, не реализация.
 */
'use strict';

// @ts-ignore — module объявлен средой Node, а не нашим кодом
if (typeof module !== 'undefined') module.exports = {};
