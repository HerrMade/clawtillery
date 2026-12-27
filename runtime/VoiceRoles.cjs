'use strict';

// Deterministic voice actor selection with family protection.
// Pure functions: no imports, no shared state, no Math.random.

const OFF = 'off';
const INTERNATIONAL = 1;
const FIRST_FIXED = 2; // dub 2..25 maps to roles[0..23]
const LAST_FIXED = 25;
const LANGS = { de: 'de', at: 'de', en: 'en', es: 'es' };

// Language from the id prefix; null for neutral banks (e.g. family, cartoon).
function langOf(id) {
  return LANGS[id.slice(0, 2)] || null;
}

// Unknown or malformed dub values behave like 0 (ordinary global slot).
function normalizeDub(dub) {
  return Number.isInteger(dub) && dub >= 0 && dub <= LAST_FIXED ? dub : 0;
}

// Stable 32-bit integer hash (murmur-style finalizer).
function hash(seed, catId, salt) {
  let h = (seed >>> 0) ^ Math.imul(catId + 1, 0x9e3779b1) ^ Math.imul(salt, 0x27d4eb2f);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// Explicitly assigned role, subject to language and family rules.
function resolveFixed(bank, role, ownOnly, roles, safe) {
  if (!role) return bank;
  const lang = langOf(role);
  if (ownOnly && lang !== langOf(bank)) return bank;
  if (!safe.has(bank) || safe.has(role)) return role;
  // Family mode: swap an adult role for the safe role of the same language.
  return roles.find((r) => safe.has(r) && langOf(r) === lang) || bank;
}

// Seeded pick from every role the current settings allow.
function resolveInternational(bank, catId, seed, ownOnly, roles, safe) {
  const family = safe.has(bank);
  const lang = langOf(bank);
  const pool = roles.filter((r) =>
    (!family || safe.has(r)) && (!ownOnly || langOf(r) === lang));
  // Neutral bank with onlyMyLanguage leaves no candidates: keep the global bank.
  if (pool.length === 0) return bank;
  // With four teams the ids of a crew are 4 apart. In the 8 roles of one language that
  // reaches only two of them, so move on by one after 8 cats and the crew gets four.
  const lap = pool.length === 8 ? Math.max(0, catId - 1) >> 3 : 0;
  return pool[(((seed >>> 0) % 24) + 11 * catId + lap) % pool.length];
}

function resolve(bank, dub, catId, seed, opt, roles, safe) {
  if (bank === OFF) return OFF;
  const o = opt || {};
  const ownOnly = !!o.onlyMyLanguage;
  const slot = normalizeDub(dub);
  if (slot >= FIRST_FIXED) {
    return resolveFixed(bank, roles[slot - FIRST_FIXED], ownOnly, roles, safe);
  }
  // mixVoices only upgrades ordinary slots; fixed roles were handled above.
  if (slot === INTERNATIONAL || o.mixVoices) {
    return resolveInternational(bank, catId, seed, ownOnly, roles, safe);
  }
  return bank;
}

// Tipsy strength 0..1. Pass the resolved bank: a global bank that is off or
// safe always resolves to off or safe, so this single check covers both.
function strength(bank, level, round, opt, safe) {
  if (bank === OFF || safe.has(bank)) return 0;
  if (!opt || !opt.tipsy || level !== 'tavern') return 0;
  return Number.isFinite(round) ? Math.min(1, Math.max(0, (round - 1) / 5)) : 0;
}

// One toast in rounds 3-4 and one in rounds 5-8, fixed per seed and cat.
function toast(seed, catId, round) {
  if (round === 3 + (hash(seed, catId, 1) & 1)) return 'vpub1';
  if (round === 5 + (hash(seed, catId, 2) & 3)) return 'vpub2';
  return null;
}

module.exports = { resolve, strength, toast };
