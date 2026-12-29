import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { createNumberFormatter, languages, localize, resolveLanguage } from '../localize.js';
import de from '../translations/de.json' with { type: 'json' };

const bundle = readFileSync(new URL('../temperature-thermometer-card.js', import.meta.url), 'utf8');

class Element extends EventTarget {
  constructor() {
    super();
    this.children = [];
    this.attributes = new Map();
    this.dataset = {};
    this.style = { setProperty() {} };
  }

  append(...children) { this.children.push(...children); }
  appendChild(child) { this.append(child); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  attachShadow() { return this.shadowRoot = new Element(); }
}

function register(language = 'en') {
  const classes = new Map();
  const window = {};
  const homeAssistant = { hass: { language } };
  runInNewContext(bundle, {
    window,
    document: {
      createElement: () => new Element(),
      querySelector: (selector) => selector === 'home-assistant' ? homeAssistant : null,
    },
    console: { info() {}, warn() {} },
    HTMLElement: Element,
    CustomEvent,
    customElements: {
      get: (name) => classes.get(name),
      define: (name, value) => classes.set(name, value),
    },
  });
  return {
    Card: classes.get('temperature-thermometer-card'),
    Editor: classes.get('temperature-thermometer-card-editor'),
    metadata: window.customCards[0],
    homeAssistant,
  };
}

test('locale detection supports regional variants and falls back to English', () => {
  for (const language of languages) assert.equal(resolveLanguage(language), language);
  assert.equal(resolveLanguage('PT_br'), 'pt-BR');
  assert.equal(resolveLanguage('pt-PT'), 'pt');
  assert.equal(resolveLanguage('de-CH'), 'de');
  assert.equal(resolveLanguage('nb-NO'), 'nb');
  assert.equal(resolveLanguage('ja-JP'), 'en');
  assert.equal(resolveLanguage(undefined), 'en');
});

test('a missing catalog entry falls back to English and placeholders remain intact', () => {
  const title = de['card.title'];
  delete de['card.title'];
  try {
    assert.equal(localize('de', 'card.title'), 'Temperature');
    assert.equal(localize('fr', 'card.debug', { version: '2.2.0', entity: 'sensor.demo' }),
      'Version 2.2.0 · sensor.demo');
  } finally {
    de['card.title'] = title;
  }
});

test('numbers follow the language and Home Assistant number-format preference', () => {
  assert.equal(createNumberFormatter('cs', 'language', 2)(18.5), '18,50');
  assert.equal(createNumberFormatter('de', 'comma_decimal', 1)(1234.5), '1,234.5');
  assert.equal(createNumberFormatter('cs', 'none', 2)(1234.5), '1234.50');
  assert.equal(createNumberFormatter('cs', 'language', 100)(1.5), '1,5' + '0'.repeat(99));
  assert.equal(createNumberFormatter('pt', 'language', 1)(12345.6), new Intl.NumberFormat('pt-PT').format(12345.6));
  assert.equal(createNumberFormatter('pt-BR', 'language', 1)(12345.6), '12.345,6');
});

test('the card relocalizes cached statistics, tooltips, and errors without refetching', async () => {
  const { Card } = register('de');
  class TestCard extends Card {
    _build() {
      for (const field of ['card', 'reading', 'statistics', 'valueEl', 'fillEl', 'tubeEl',
        'bulbEl', 'errEl', 'table', 'tbody', 'banner']) {
        this['_' + field] = new Element();
      }
      this._headers = [new Element(), new Element(), new Element()];
    }
  }
  const card = new TestCard();
  const entity = 'sensor.demo';
  let requests = 0;
  const hass = {
    language: 'en',
    states: { [entity]: { state: '19.5', attributes: { unit_of_measurement: '°C' } } },
    callApi: async () => {
      requests++;
      return [[{ state: '12.3' }, { state: '19.5' }]];
    },
  };
  card.isConnected = true;
  assert.throws(() => card.setConfig({}), /Wähle einen Temperatursensor aus/);
  card.setConfig({ entity, sections: ['daily'], debug_banner: true });
  assert.equal(card._card.attributes.get('header'), 'Temperatur');
  card.hass = hass;
  await setImmediate();
  assert.equal(card._tbody.children[0].children[1].textContent, '19.5 °C');

  card.hass = { ...hass, language: 'cs-CZ' };
  assert.equal(card._card.attributes.get('header'), 'Teplota');
  assert.match(card._banner.textContent, /^Verze .*sensor\.demo$/);
  assert.equal(card._headers[1].title, 'Nejvyšší teplota za období');
  assert.equal(card._table.attributes.get('aria-label'), 'Statistiky teploty');
  assert.equal(card._valueEl.textContent, '19,5 °C');
  assert.deepEqual(card._tbody.children[0].children.map(({ textContent }) => textContent),
    ['Denní', '19,5 °C', '12,3 °C']);
  assert.equal(requests, 1);

  card.setConfig({ entity, sections: ['daily'], title: 'Patio' });
  card.hass = { ...hass, language: 'ja-JP' };
  assert.equal(card._card.attributes.get('header'), 'Patio');
  assert.equal(card._headers[0].textContent, 'Period');
  card.setConfig({ entity: 'sensor.other', sections: ['daily'] });
  card.hass = { ...hass, language: 'sk', callApi: async () => { throw new Error('test'); } };
  card.setConfig({ entity: 'sensor.failure', sections: ['daily'] });
  await setImmediate();
  assert.equal(card._valueEl.textContent, 'Nedostupné');
  assert.equal(card._errEl.textContent, 'Niektoré štatistiky sa nepodarilo načítať.');
});

test('the editor keeps its form, values, and option identifiers when the language changes', () => {
  const { Editor, metadata, homeAssistant } = register('pt-PT');
  const editor = new Editor();
  const config = { entity: 'sensor.demo', color_mode: 'static', sections: ['monthly'] };
  editor.setConfig(config);
  const form = editor.shadowRoot.children[0];
  const options = (field) => form.schema.find(({ name }) => name === field).selector.select.options;
  assert.equal(metadata.name, 'Termómetro');
  assert.equal(form.computeLabel({ name: 'unit' }), 'Unidade apresentada');
  assert.equal(options('value_position')[1].label, 'Abaixo do termómetro');

  editor.hass = { language: 'pt-BR' };
  homeAssistant.hass.language = 'pt-BR';
  assert.equal(metadata.name, 'Termômetro');
  assert.equal(editor.shadowRoot.children[0], form);
  assert.deepEqual(form.data.sections, ['monthly']);
  assert.equal(form.computeLabel({ name: 'unit' }), 'Unidade exibida');
  assert.match(form.computeHelper({ name: 'theme_colors' }), /termômetro/);
  assert.equal(options('value_position')[1].label, 'Abaixo do termômetro');
  assert.equal(options('color_mode')[1].value, 'static');
  assert.equal(options('sections')[1].value, 'monthly');

  for (const language of languages) {
    editor.hass = { language };
    for (const field of form.schema) {
      assert.ok(form.computeLabel(field), `${language}: ${field.name}`);
      for (const option of field.selector.select?.options ?? []) {
        assert.ok(option.label, `${language}: ${option.value}`);
      }
    }
  }

  let edited;
  editor.addEventListener('config-changed', (event) => { edited = event.detail.config; });
  form.dispatchEvent(new CustomEvent('value-changed', { detail: { value: { ...config, color_mode: 'spectrum' } } }));
  assert.equal(edited.color_mode, 'spectrum');
});
