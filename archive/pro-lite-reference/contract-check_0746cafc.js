// @ts-check
/**
 * @file infra/contracts/contract-check.js — проверка реестра contracts.js (I1)
 * @status ready — инфраструктура, от модели не зависит (PRO-lite_скелет.md §4)
 * @in     contracts.js (CONTRACTS)
 * @out    SchemaBundle — пока только код возврата: 0 — реестр валиден, 1 — есть ошибки
 * @inv    проверка не меняет реестр; правила ниже — единственный источник «валиден»
 * @depends contracts.js
 * @source PRO-lite_скелет.md §4 (infra/contracts)
 *
 * Запуск: node infra/contracts/contract-check.js
 *
 * Что проверяется (только то, что реестр обещает сам):
 *   1. CONTRACTS — непустой массив;
 *   2. name — непустая строка, уникальная;
 *   3. kind — из закрытого списка;
 *   4. owner — строка либо null;
 *   5. readers — массив строк;
 *   6. definedIn — строка либо null;
 *   7. kind='deferred' — note обязателен: отложенное без причины неотличимо от забытого.
 *
 * Чего проверка НЕ делает: не требует owner у kind='contract' (в реестре есть
 * HardwareCatalog v1 и LaborNorms v1 с owner:null — это зафиксированная дыра, а не ошибка формата)
 * и не проверяет существование файлов из definedIn: там встречаются ссылки вида
 * «C6-развёртка-контракт.md §3.3», а не пути.
 */
'use strict';

const KINDS = ['contract', 'new', 'deferred', 'projection', 'confirmed', 'port'];

/** @returns {{errors: string[], warnings: string[]}} */
function checkContracts(contracts) {
  /** @type {string[]} */ const errors = [];
  /** @type {string[]} */ const warnings = [];
  const seen = new Set();

  if (!Array.isArray(contracts) || contracts.length === 0) {
    return { errors: ['CONTRACTS: ожидался непустой массив'], warnings };
  }

  contracts.forEach((c, i) => {
    const at = `#${i} ${c && c.name ? c.name : '(без имени)'}`;

    if (!c || typeof c !== 'object') {
      errors.push(`${at}: элемент не объект`);
      return;
    }
    if (typeof c.name !== 'string' || c.name.trim() === '') {
      errors.push(`${at}: name — непустая строка`);
    } else if (seen.has(c.name)) {
      errors.push(`${at}: name дублируется`);
    } else {
      seen.add(c.name);
    }
    if (!KINDS.includes(c.kind)) {
      errors.push(`${at}: kind='${c.kind}' вне списка ${KINDS.join('|')}`);
    }
    if (c.owner !== null && typeof c.owner !== 'string') {
      errors.push(`${at}: owner — строка либо null`);
    }
    if (c.owner === null && c.kind === 'contract') {
      warnings.push(`${at}: у действующего контракта нет владельца`);
    }
    if (!Array.isArray(c.readers) || c.readers.some((r) => typeof r !== 'string' || r.trim() === '')) {
      errors.push(`${at}: readers — массив непустых строк`);
    } else if (c.readers.length === 0) {
      warnings.push(`${at}: readers пуст — контракт никто не читает`);
    }
    if (c.definedIn !== null && typeof c.definedIn !== 'string') {
      errors.push(`${at}: definedIn — строка либо null`);
    }
    if (c.kind === 'deferred' && (typeof c.note !== 'string' || c.note.trim() === '')) {
      errors.push(`${at}: kind='deferred' требует note с причиной отсрочки`);
    }
  });

  return { errors, warnings };
}

function main() {
  // @ts-ignore — module объявлен средой Node, а не нашим кодом
  const { CONTRACTS } = require('../../contracts/contracts.js');
  const { errors, warnings } = checkContracts(CONTRACTS);

  warnings.forEach((w) => console.warn(`warn  ${w}`));
  errors.forEach((e) => console.error(`error ${e}`));

  const total = Array.isArray(CONTRACTS) ? CONTRACTS.length : 0;
  if (errors.length > 0) {
    console.error(`\n${total} записей, ${errors.length} ошибок, ${warnings.length} предупреждений`);
    process.exitCode = 1;
    return;
  }
  console.log(`${total} записей, 0 ошибок, ${warnings.length} предупреждений — реестр валиден`);
}

/** Прямой запуск: node infra/contracts/contract-check.js (не require из тестов). */
function isDirectRun() {
  if (typeof process === 'undefined' || !process.argv[1]) return false;
  return require('path').resolve(process.argv[1]) === __filename;
}

if (typeof module !== 'undefined' && isDirectRun()) main();

// @ts-ignore — module объявлен средой Node, а не нашим кодом
if (typeof module !== 'undefined') module.exports = { checkContracts, KINDS };
