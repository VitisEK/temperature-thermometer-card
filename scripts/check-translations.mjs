import { readFile, readdir } from 'node:fs/promises';
import { languages } from '../localize.js';

const directory = new URL('../translations/', import.meta.url);
const expected = ['en', 'de', 'nl', 'fr', 'es', 'it', 'pl', 'cs', 'sv', 'pt', 'pt-BR', 'nb', 'da', 'fi', 'sk'];
const files = (await readdir(directory)).filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -5));
const errors = [];
for (const language of expected) {
  if (!files.includes(language)) errors.push(`Missing translation file for ${language}`);
  if (!languages.includes(language)) errors.push(`Missing catalog registration for ${language}`);
}
for (const language of new Set([...files, ...languages])) {
  if (!expected.includes(language)) errors.push(`Unexpected language ${language}`);
}

const readCatalog = async (language) => JSON.parse(await readFile(new URL(`${language}.json`, directory), 'utf8'));
const english = await readCatalog('en');
const keys = Object.keys(english);
const placeholders = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join(',');

for (const language of files) {
  const catalog = await readCatalog(language);
  for (const key of keys) {
    const value = catalog[key];
    if (typeof value !== 'string' || value.trim() === '') {
      errors.push(`${language}: missing or empty value for ${key}`);
    } else if (typeof english[key] === 'string' && placeholders(value) !== placeholders(english[key])) {
      errors.push(`${language}: placeholders differ from English for ${key}`);
    }
  }
  for (const key of Object.keys(catalog)) {
    if (!Object.prototype.hasOwnProperty.call(english, key)) errors.push(`${language}: extra key ${key}`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Validated ${keys.length} translation keys in ${languages.length} languages.`);
}
