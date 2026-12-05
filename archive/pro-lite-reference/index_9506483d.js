// @ts-check
/**
 * @file unfold/index.js — C6: развёртка CabinetConfig → ProductModel
 * @status ready — контракт зафиксирован: C6-развёртка-контракт.md §2 (unfold)
 * @in     CabinetConfig + ctx {calcRules, calcRulesVersion, room, validation, catalog, catalogVersion}
 * @out    {ok:true, model:ProductModel} | {ok:false, errors:UnfoldError[]}
 * @depends ProductModel (маркер в app/release.js), CalcRules, RoomModel
 * @source spec/C6-развёртка-контракт.md §2, §5
 * @inv    модель не возвращается частично; errors непуст; пути адресные; нет записи на диск,
 *         чтения часов и случайных чисел; config не меняется (C6 §2 «Чистота»)
 *
 * Имена функций здесь зафиксированы контрактом (в отличие от остальных паспортов):
 * unfold(config, ctx) — единственная точка входа C6.
 */
'use strict';

/**
 * @param {import('../app/release.js').CabinetConfig} config
 * @param {Object} ctx
 * @returns {{ok: true, model: Object} | {ok: false, errors: Object[]}}
 */
function unfold(config, ctx) {
  throw new Error('E-NOT-IMPLEMENTED: C6 unfold — контракт есть, реализация ещё не написана');
}

// @ts-ignore — module объявлен средой Node, а не нашим кодом
if (typeof module !== 'undefined') module.exports = { unfold };
