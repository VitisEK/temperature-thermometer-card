/* SPDX-License-Identifier: GPL-3.0-only */

import { createNumberFormatter, homeAssistantLanguage, localize } from './localize.js';
import manifest from './package.json' with { type: 'json' };

(function(){
  'use strict';
  var CARD_TAG = 'temperature-thermometer-card';
  var STAT_SECTIONS = ['daily', 'monthly', 'yearly'];
  var DAY_MS = 24 * 60 * 60 * 1000;
  var nextClipId = 0;
  if (window.__TT_CARD_VER) { try { console.info('[TT-Card] Replacing previous version', window.__TT_CARD_VER); } catch(_){} }
  window.__TT_CARD_VER = manifest.version;

  function numberOr(value, fallback) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return fallback;
    var number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }
  function recorderExtrema(points) {
    var min = Infinity, max = -Infinity;
    for (var point of points) {
      min = Math.min(min, numberOr(point.min, Infinity));
      max = Math.max(max, numberOr(point.max, -Infinity));
    }
    return { min, max };
  }
  function usesRecorder(start, end) {
    return end.getTime() - start.getTime() > 2 * DAY_MS;
  }
  function isMidnight(date) {
    return date.getHours() === 0 && date.getMinutes() === 0;
  }
  function usesLocalTimeZone(hass) {
    try {
      var timeZone = hass.config?.time_zone;
      return !!timeZone && new Intl.DateTimeFormat(undefined, { timeZone }).resolvedOptions().timeZone ===
        new Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch (error) {
      if (error instanceof RangeError) return false;
      throw error;
    }
  }
  function clamp01(x){ return x<0?0:(x>1?1:x); }
  function lerp(a,b,t){ return a+(b-a)*t; }
  function lerpColor(c1,c2,t){ // colors as [r,g,b]
    return [ Math.round(lerp(c1[0],c2[0],t)), Math.round(lerp(c1[1],c2[1],t)), Math.round(lerp(c1[2],c2[2],t)) ];
  }
  function rgbStr(c){ return 'rgb('+c[0]+','+c[1]+','+c[2]+')'; }

  // build spectrum color with yellow at optimum
  function spectrumColor(temp, minT, maxT, optimum){
    if (minT>=maxT) { maxT=minT+1; }
    var t = (temp - minT)/(maxT-minT); t = clamp01(t);
    var tOpt = (optimum - minT)/(maxT-minT); tOpt = clamp01(tOpt);

    var leftStops = [ [0,114,255], [0,200,255], [0,200,0], [255,215,0] ];
    var rightStops = [ [255,215,0], [255,165,0], [220,0,0] ];

    if (t <= tOpt){
      var lt = tOpt>0 ? (t / tOpt) : 0; // normalize to 0..1
      var seg = lt*3; var i = Math.floor(seg); if (i>2) i=2; var frac = seg - i;
      return rgbStr( lerpColor(leftStops[i], leftStops[i+1], frac) );
    } else {
      var rt = (t - tOpt)/Math.max(1e-6, (1 - tOpt));
      var seg2 = rt*2; var j = Math.floor(seg2); if (j>1) j=1; var frac2 = seg2 - j;
      return rgbStr( lerpColor(rightStops[j], rightStops[j+1], frac2) );
    }
  }

  class TemperatureThermometerCard extends HTMLElement {
    constructor(){
      super();
      this._stats = {};
      this._statsKey = null;
      this._statsRequest = null;
      this._lastFetch = 0;
    }

    static getConfigElement(){ try { return document.createElement('temperature-thermometer-card-editor'); } catch(e) { return document.createElement('div'); } }
    static getStubConfig(hass, entities){ var guess=(entities&&entities.find(function(e){return e.indexOf('sensor.')===0;}))||'sensor.example_temperature'; return { entity: guess }; }

    setConfig(config){
      if (!config || !config.entity) throw new Error(localize(homeAssistantLanguage(this._hass), 'error.entityRequired'));
      var defaults={
        unit:undefined, precision:1, show_table:true,
        sections:STAT_SECTIONS, stats_interval:300, theme_colors:{},
        debug_banner:false,
        font_sizes:{ value_rem:1.6, table_rem:1.0, title_rem:1.0 },
        value_position:'left',
        scale_min:-20, scale_max:40,
        optimum:20,
        color_mode:'spectrum'
      };
      var fs = Object.assign({}, defaults.font_sizes, (config.font_sizes||{}));
      var merged = Object.assign({}, defaults, config);
      merged.font_sizes = fs;
      var sections = Array.isArray(config.sections) ? config.sections : STAT_SECTIONS;
      merged.sections = Array.from(new Set(sections.filter(function(section){ return STAT_SECTIONS.includes(section); })));
      merged.precision = Math.max(0, Math.min(100, Math.trunc(numberOr(merged.precision, defaults.precision))));
      merged.stats_interval = numberOr(merged.stats_interval, defaults.stats_interval);
      if (merged.stats_interval <= 0) merged.stats_interval = defaults.stats_interval;
      merged.scale_min = numberOr(merged.scale_min, defaults.scale_min);
      merged.scale_max = numberOr(merged.scale_max, defaults.scale_max);
      if (merged.scale_max <= merged.scale_min) {
        merged.scale_min = defaults.scale_min;
        merged.scale_max = defaults.scale_max;
      }
      merged.optimum = numberOr(merged.optimum, defaults.optimum);
      this._config = merged;
      if (!this._card) this._build();
      this._applyStatic();
      this._update();
    }

    set hass(hass){ this._hass=hass; this._update(); }
    connectedCallback(){ this._update(); }
    disconnectedCallback(){ this._statsRequest = null; }
    getCardSize(){ return 5; }

    _build(){
      var card = document.createElement('ha-card');
      var css = document.createElement('style');
      var cssParts = [];
      cssParts.push('.ttc-wrap{display:flex;flex-wrap:wrap;gap:16px;align-items:center;padding:12px 16px 16px;}');
      cssParts.push('.ttc-reading{display:flex;align-items:center;gap:12px;max-width:100%;}');
      cssParts.push('.ttc-reading[data-position="below"]{flex-direction:column-reverse;}');
      cssParts.push('.ttc-reading[data-position="below"] .ttc-value{text-align:center;}');
      cssParts.push('.ttc-reading svg{width:60px;height:180px;flex-shrink:0;}');
      cssParts.push('.ttc-value{font-weight:700;overflow-wrap:anywhere;min-width:0;}');
      cssParts.push('.ttc-statistics{flex:1 1 11rem;min-width:0;}');
      cssParts.push('.ttc-statistics table{width:100%;border-collapse:collapse;table-layout:fixed;overflow-wrap:anywhere;}');
      cssParts.push('.ttc-statistics th,.ttc-statistics td{padding:6px 4px;text-align:start;}');
      cssParts.push('.ttc-statistics thead{border-bottom:1px solid var(--divider-color);}');
      cssParts.push('.ttc-statistics tbody th{font-weight:400;}');
      cssParts.push('.ttc-max{color:var(--error-color);font-weight:600;}');
      cssParts.push('.ttc-min{color:var(--primary-color);font-weight:600;}');
      cssParts.push('.ttc-error{color:var(--error-color);padding-block-start:6px;}');
      cssParts.push('.ttc-banner{position:absolute;top:6px;inset-inline-end:8px;font-size:.70rem;opacity:.6;}');
      css.textContent = cssParts.join('\n');

      var wrap = document.createElement('div'); wrap.className='ttc-wrap';
      var reading = document.createElement('div'); reading.className='ttc-reading';

      // Value (left column)
      var valueBox = document.createElement('div'); valueBox.className='ttc-value'; valueBox.textContent='—';

      // SVG thermometer (middle column)
      var svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('aria-hidden','true'); svg.setAttribute('viewBox','0 0 60 180'); svg.setAttribute('preserveAspectRatio','xMidYMid meet');
      var defs = document.createElementNS(svg.namespaceURI,'defs');
      var clipId = 'ttc-clip-' + (++nextClipId);
      var clip = document.createElementNS(svg.namespaceURI,'clipPath'); clip.setAttribute('id',clipId);
      var clipRect = document.createElementNS(svg.namespaceURI,'rect'); clipRect.setAttribute('x','20'); clipRect.setAttribute('y','8'); clipRect.setAttribute('width','20'); clipRect.setAttribute('height','140'); clipRect.setAttribute('rx','10'); clipRect.setAttribute('ry','10');
      clip.appendChild(clipRect); defs.appendChild(clip); svg.appendChild(defs);
      var tube = document.createElementNS(svg.namespaceURI,'rect'); tube.setAttribute('x','20'); tube.setAttribute('y','8'); tube.setAttribute('width','20'); tube.setAttribute('height','140'); tube.setAttribute('rx','10'); tube.setAttribute('ry','10'); tube.setAttribute('fill','var(--card-background-color, white)'); tube.setAttribute('stroke','var(--secondary-text-color)'); tube.setAttribute('stroke-width','3'); svg.appendChild(tube);
      var g = document.createElementNS(svg.namespaceURI,'g'); g.setAttribute('clip-path','url(#' + clipId + ')');
      var fill = document.createElementNS(svg.namespaceURI,'rect'); fill.setAttribute('class','fill'); fill.setAttribute('x','21'); fill.setAttribute('y','148'); fill.setAttribute('width','18'); fill.setAttribute('height','0'); fill.setAttribute('fill','var(--accent-color)'); g.appendChild(fill); svg.appendChild(g);
      var bulb = document.createElementNS(svg.namespaceURI,'circle'); bulb.setAttribute('cx','30'); bulb.setAttribute('cy','158'); bulb.setAttribute('r','18'); bulb.setAttribute('fill','var(--error-color)'); bulb.setAttribute('stroke','var(--card-background-color, white)'); bulb.setAttribute('stroke-width','3'); svg.appendChild(bulb);
      // Right: table + error
      var right = document.createElement('div');
      right.className = 'ttc-statistics';
      right.innerHTML = '<table><thead><tr><th scope="col"></th><th scope="col"></th>' +
        '<th scope="col"></th></tr></thead><tbody></tbody></table>' +
        '<div class="ttc-error" role="status" hidden></div>';

      // Banner
      var banner = document.createElement('div'); banner.className='ttc-banner'; banner.hidden=true;

      reading.append(valueBox, svg);
      wrap.append(reading, right);
      card.appendChild(css); card.appendChild(wrap); card.appendChild(banner);

      this._card = card;
      this._reading = reading;
      this._statistics = right;
      this._valueEl = valueBox; this._fillEl = fill; this._tubeEl = tube; this._bulbEl = bulb;
      this._errEl = right.querySelector('.ttc-error');
      this._table = right.querySelector('table');
      this._headers = this._table.querySelectorAll('thead th');
      this._tbody = right.querySelector('tbody');
      this._banner = banner;
      this.appendChild(card);
    }

    _applyStatic(){
      var fs = this._config.font_sizes;
      this._valueEl.style.fontSize = numberOr(fs.value_rem, 1.6) + 'rem';
      this._statistics.style.fontSize = numberOr(fs.table_rem, 1) + 'rem';
      this._card.style.setProperty('--ha-card-header-font-size', numberOr(fs.title_rem, 1) + 'rem');
      this._reading.dataset.position = this._config.value_position === 'below' ? 'below' : 'left';
      this._statistics.hidden = !this._config.show_table || this._config.sections.length === 0;
      var colors = this._config.theme_colors || {};
      this._tubeEl.setAttribute('stroke', colors.tube || 'var(--secondary-text-color)');
      this._banner.hidden = !this._config.debug_banner;
    }

    _renderLabels(language){
      if (this._labelConfig === this._config && this._labelLanguage === language) return;
      this._labelConfig = this._config;
      this._labelLanguage = language;

      var title = this._config.title === undefined ? localize(language, 'card.title') : this._config.title;
      this._card.setAttribute('lang', language);
      this._card.setAttribute('header', title || '');
      this._banner.textContent = localize(language, 'card.debug', {
        version: window.__TT_CARD_VER,
        entity: this._config.entity,
      });
      this._table.setAttribute('aria-label', localize(language, 'table.caption'));
      this._headers[0].textContent = localize(language, 'table.period');
      this._headers[1].textContent = localize(language, 'table.max');
      this._headers[1].title = localize(language, 'table.maxHint');
      this._headers[1].setAttribute('aria-label', this._headers[1].title);
      this._headers[2].textContent = localize(language, 'table.min');
      this._headers[2].title = localize(language, 'table.minHint');
      this._headers[2].setAttribute('aria-label', this._headers[2].title);
    }

    _update(skipRefresh){
      if (!this._config) return;
      var language = homeAssistantLanguage(this._hass);
      this._renderLabels(language);
      if (!this._hass) return;
      var numberFormat = this._hass.locale?.number_format;
      var precision = this._config.precision;
      if (this._numberLanguage !== language || this._numberFormat !== numberFormat || this._numberPrecision !== precision) {
        this._numberFormatter = createNumberFormatter(language, numberFormat, precision);
        this._numberLanguage = language;
        this._numberFormat = numberFormat;
        this._numberPrecision = precision;
      }
      var entId = this._config.entity;
      var st = this._hass.states?.[entId];
      var val = numberOr(st?.state, null);
      var unit = this._config.unit ?? st?.attributes?.unit_of_measurement ?? '';
      this._renderReading(val, unit, language);
      this._updateStats(entId, skipRefresh);
      if (!this._statistics.hidden) this._renderTable(unit, language);
    }

    _renderReading(value, unit, language){
      var text = value === null ? localize(language, 'card.unavailable') : this._format(value, unit);
      if (this._valueEl.textContent !== text) this._valueEl.textContent = text;

      // The config object changes only when settings change.
      if (this._readingConfig === this._config && this._readingValue === value) return;
      this._readingConfig = this._config;
      this._readingValue = value;
      var min = this._config.scale_min;
      var max = this._config.scale_max;
      var clamped = value === null ? min : Math.max(min, Math.min(max, value));
      var height = 140 * ((clamped - min) / (max - min));
      this._fillEl.setAttribute('y', String(148 - height));
      this._fillEl.setAttribute('height', String(height));
      this._bulbEl.setAttribute('fill', value === null ? 'var(--disabled-text-color)' : 'var(--error-color)');

      var customFill = this._config.color_mode === 'static' && this._config.theme_colors?.fill;
      this._fillEl.setAttribute('fill', customFill || spectrumColor(clamped, min, max, this._config.optimum));
    }

    _format(value, unit){
      if (!Number.isFinite(value)) return '—';
      var formatted = this._numberFormatter(value);
      return unit ? formatted + ' ' + unit : formatted;
    }

    _updateStats(entity, skipRefresh){
      var sections = this._statistics.hidden ? [] : this._config.sections;
      var now = new Date();
      var year = now.getFullYear();
      var month = now.getMonth();
      var starts = {
        daily: new Date(year, month, now.getDate()),
        monthly: new Date(year, month, 1),
        yearly: new Date(year, 0, 1)
      };
      var key = sections.length ? JSON.stringify([entity, STAT_SECTIONS.filter(function(section){
        return sections.includes(section);
      }).map(function(section){ return [section, starts[section].getTime()]; })]) : null;
      if (key !== this._statsKey) {
        this._statsKey = key;
        this._statsRequest = null;
        this._stats = {};
        this._statsFailed = false;
        this._lastFetch = 0;
      }
      if (skipRefresh || !this.isConnected || key === null || this._statsRequest) return;

      var interval = this._config.stats_interval;
      if (this._statsFailed) interval = Math.min(interval, 30);
      if (this._lastFetch && now.getTime() - this._lastFetch < interval * 1000) return;
      var request = {};
      this._statsRequest = request;
      this._refreshStats(request, this._hass, entity, sections, starts, now);
    }

    async _refreshStats(request, hass, entity, sections, starts, now){
      var recorderStarts = sections.map((section) => starts[section]).filter((start) => usesRecorder(start, now));
      var requests = this._recorderRequests(hass, entity, recorderStarts, starts.daily, now);
      var results = await Promise.allSettled(sections.map((section) => {
        var start = starts[section];
        var timestamp = start.getTime();
        if (!requests.has(timestamp)) requests.set(timestamp, this._fetchHistoryExtrema(hass, entity, start, now));
        return requests.get(timestamp);
      }));
      if (this._statsRequest !== request) return;

      var stats = { ...this._stats };
      var failed = false;
      results.forEach(function(result, index){
        var section = sections[index];
        if (result.status === 'fulfilled') {
          stats[section] = result.value;
        } else {
          failed = true;
          console.warn('[TT-Card] Failed to load ' + section + ' statistics', result.reason);
        }
      });
      this._stats = stats;
      this._statsFailed = failed;
      this._lastFetch = Date.now();
      this._statsRequest = null;
      this._update(true);
    }

    _recorderRequests(hass, entity, starts, today, end){
      var ranges = Array.from(new Map(starts.map((start) => [start.getTime(), start])).values());
      if (!ranges.length) return new Map();
      var first = new Date(Math.min(...ranges.map((start) => start.getTime())));
      var hourly = (start) => this._fetchRecorderRows(hass, entity, start, end, 'hour').then(recorderExtrema);

      // Recorder expands day queries to whole days in the server's time zone.
      // Keep short ranges and uncertain day boundaries on the exact hourly path.
      if (today - first < 7 * DAY_MS || !isMidnight(today) ||
          !ranges.every(isMidnight) || !usesLocalTimeZone(hass)) {
        return new Map(ranges.map((start) => [start.getTime(), hourly(start)]));
      }

      // An end time inside yesterday keeps today's bucket out of the day query.
      var yesterdayEnd = new Date(today.getTime() - 1);
      var dayRows = this._fetchRecorderRows(hass, entity, first, yesterdayEnd, 'day');
      var todayExtrema = end > today ? hourly(today) : Promise.resolve(recorderExtrema([]));
      var summary = Promise.all([dayRows, todayExtrema]).then(([days, tail]) => {
        // Check the server's bucket bounds before using whole days for any range.
        var usable = days.every((day) => Number.isFinite(day.start) && Number.isFinite(day.end) &&
          day.start >= first.getTime() && day.start < day.end && day.end <= today.getTime() &&
          ranges.every((start) => !(day.start < start.getTime() && day.end > start.getTime())));
        return usable ? { days, tail } : null;
      }).catch(() => null);

      return new Map(ranges.map((start) => [start.getTime(), summary.then((result) => {
        if (!result) return hourly(start);
        var closedDays = recorderExtrema(result.days.filter((day) => day.start >= start.getTime()));
        return {
          min: Math.min(closedDays.min, result.tail.min),
          max: Math.max(closedDays.max, result.tail.max)
        };
      })]));
    }

    async _fetchRecorderRows(hass, entity, start, end, period){
      var stats = await hass.callWS({
        type: 'recorder/statistics_during_period',
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        statistic_ids: [entity],
        period,
        types: ['min', 'max']
      });
      return stats?.[entity] ?? [];
    }

    async _fetchHistoryExtrema(hass, ent, start, end){
      var path = 'history/period/' + start.toISOString() + '?filter_entity_id=' + encodeURIComponent(ent) +
        '&end_time=' + encodeURIComponent(end.toISOString()) + '&minimal_response=1&no_attributes=1';
      var history = await hass.callApi('GET', path);
      var low = Infinity, high = -Infinity;
      for (var entry of history?.[0] ?? []) {
        var value = numberOr(entry.state, null);
        if (value === null) continue;
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
      return { min: low, max: high };
    }

    _renderTable(unit, language){
      var view = [this._config, this._stats, unit, language, this._numberFormatter];
      if (this._tableView && view.every((value, index) => value === this._tableView[index])) return;
      this._tableView = view;

      var rows = this._config.sections.map((section) => {
        var stats = this._stats[section];
        var row = document.createElement('tr');
        var period = document.createElement('th');
        period.scope = 'row';
        period.textContent = localize(language, 'period.' + section);
        var max = document.createElement('td');
        max.className = 'ttc-max';
        max.textContent = this._format(stats?.max, unit);
        var min = document.createElement('td');
        min.className = 'ttc-min';
        min.textContent = this._format(stats?.min, unit);
        row.append(period, max, min);
        return row;
      });
      this._tbody.replaceChildren(...rows);
      this._errEl.hidden = !this._statsFailed;
      this._errEl.textContent = this._statsFailed ? localize(language, 'error.statistics') : '';
    }
  }

  class TemperatureThermometerCardEditor extends HTMLElement {
    constructor(){ super(); this._config={}; this._hass=null; this._form=null; }
    setConfig(cfg){
      this._config = Object.assign({}, cfg || {});
      if (!this._form) this._build();
      this._form.data = this._config;
    }
    set hass(hass){
      this._hass = hass;
      if (this._form) {
        this._form.hass = hass;
        this._localizeForm();
      }
    }
    _schema(language){ return [
      { name:'entity', selector:{ entity:{ domain:'sensor' } } },
      { name:'title', selector:{ text:{} } },
      { name:'unit', selector:{ text:{} } },
      { name:'precision', selector:{ number:{ min:0, max:3, mode:'box' } } },
      { name:'show_table', selector:{ boolean:{} } },
      { name:'sections', selector:{ select:{ multiple:true, mode:'list', options:STAT_SECTIONS.map((value) => ({
        value, label: localize(language, 'period.' + value)
      })) } } },
      { name:'stats_interval', selector:{ number:{ min:60, max:3600, step:60, mode:'slider' } } },
      { name:'font_sizes', selector:{ object:{} } },
      { name:'value_position', selector:{ select:{ options:['left', 'below'].map((value) => ({
        value, label: localize(language, 'option.' + value)
      })) } } },
      { name:'scale_min', selector:{ number:{ min:-100, max:100, mode:'box' } } },
      { name:'scale_max', selector:{ number:{ min:-100, max:100, mode:'box' } } },
      { name:'optimum', selector:{ number:{ min:-50, max:100, mode:'box' } } },
      { name:'color_mode', selector:{ select:{ options:['spectrum', 'static'].map((value) => ({
        value, label: localize(language, 'option.' + value)
      })) } } },
      { name:'theme_colors', selector:{ object:{} } },
      { name:'debug_banner', selector:{ boolean:{} } }
    ]; }
    _localizeForm(){
      var language = homeAssistantLanguage(this._hass);
      if (language === this._formLanguage) return;
      this._formLanguage = language;
      this._form.lang = language;
      this._form.computeLabel = (field) => localize(language, 'editor.' + field.name);
      this._form.computeHelper = (field) => localize(language, 'help.' + field.name) ?? '';
      this._form.schema = this._schema(language);
    }
    _build(){
      var root = this.attachShadow({mode:'open'});
      this._form = document.createElement('ha-form');
      this._form.hass = this._hass;
      this._localizeForm();
      this._form.addEventListener('value-changed', (event) => {
        if (!event.detail?.value) return;
        this._config = event.detail.value;
        this.dispatchEvent(new CustomEvent('config-changed', {
          detail: { config: this._config }, bubbles: true, composed: true
        }));
      });
      root.appendChild(this._form);
    }
  }

  try { if (!customElements.get(CARD_TAG)) customElements.define(CARD_TAG, TemperatureThermometerCard); } catch(e) { console.error('[TT-Card] Failed to define custom element:', e); }
  try { if (!customElements.get(CARD_TAG+'-editor')) customElements.define(CARD_TAG+'-editor', TemperatureThermometerCardEditor); } catch(e) { }
  window.customCards = window.customCards || [];
  if (Array.isArray(window.customCards) && !window.customCards.some((card) => card?.type === CARD_TAG)) {
    window.customCards.push({
      type: CARD_TAG,
      get name(){ return localize(homeAssistantLanguage(), 'card.name'); },
      get description(){ return localize(homeAssistantLanguage(), 'card.description'); },
    });
  }
  try { console.info('[TT-Card] Loaded', window.__TT_CARD_VER); } catch(_){ }
})();
