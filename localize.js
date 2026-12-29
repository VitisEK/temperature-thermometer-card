import en from './translations/en.json' with { type: 'json' };
import de from './translations/de.json' with { type: 'json' };
import nl from './translations/nl.json' with { type: 'json' };
import fr from './translations/fr.json' with { type: 'json' };
import es from './translations/es.json' with { type: 'json' };
import it from './translations/it.json' with { type: 'json' };
import pl from './translations/pl.json' with { type: 'json' };
import cs from './translations/cs.json' with { type: 'json' };
import sv from './translations/sv.json' with { type: 'json' };
import pt from './translations/pt.json' with { type: 'json' };
import ptBR from './translations/pt-BR.json' with { type: 'json' };
import nb from './translations/nb.json' with { type: 'json' };
import da from './translations/da.json' with { type: 'json' };
import fi from './translations/fi.json' with { type: 'json' };
import sk from './translations/sk.json' with { type: 'json' };

const catalogs = { en, de, nl, fr, es, it, pl, cs, sv, pt, 'pt-BR': ptBR, nb, da, fi, sk };
export const languages = Object.keys(catalogs);

export function resolveLanguage(language) {
  const tag = String(language ?? '').trim().replace(/_/g, '-').toLowerCase();
  if (/^pt(?:-latn)?-br(?:-|$)/.test(tag)) return 'pt-BR';
  const base = tag.split('-')[0];
  return Object.prototype.hasOwnProperty.call(catalogs, base) ? base : 'en';
}

export function homeAssistantLanguage(hass) {
  const document = globalThis.document;
  return resolveLanguage(hass?.language || document?.querySelector?.('home-assistant')?.hass?.language ||
    document?.documentElement?.lang);
}

export function localize(language, key, values = {}) {
  if (!Object.prototype.hasOwnProperty.call(en, key)) return undefined;
  const message = (catalogs[language] ?? en)[key] || en[key];
  return message.replace(/\{(\w+)\}/g, (placeholder, name) => values[name] ?? placeholder);
}

const numberLocales = {
  comma_decimal: 'en-US',
  decimal_comma: 'de',
  space_comma: 'fr',
  quote_decimal: 'de-CH',
};

export function createNumberFormatter(language, preference, precision) {
  if (preference === 'none') return (value) => value.toFixed(precision);
  const languageLocale = language === 'pt' ? 'pt-PT' : language;
  const locale = preference === 'system' ? undefined : numberLocales[preference] ?? languageLocale;
  try {
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    }).format;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    // Older browsers accept fewer decimal places than existing YAML configurations can request.
    const decimal = new Intl.NumberFormat(locale).formatToParts(1.1).find((part) => part.type === 'decimal').value;
    return (value) => value.toFixed(precision).replace('.', decimal);
  }
}
