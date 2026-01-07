/*
  temperature-thermometer-card.js — SVG build (Fixed for LTS)
  Version: 2.2.0
  ---------------------------------------------------------------
  Pure HTMLElement + SVG, safe for HA mobile app.
  Fix:
    - Uses Long Term Statistics (LTS) for Monthly/Yearly data
  New:
    - debug_banner (boolean)
    - font_sizes: { value_rem, table_rem, title_rem }
    - scale_min / scale_max (default -20 / 40)
    - value_position: 'left' | 'below' (default 'left')
    - spectrum color of mercury with configurable optimum (default 20°C)
*/

(function(){
  'use strict';
  var CARD_TAG = 'temperature-thermometer-card';
  if (window.__TT_CARD_VER) { try { console.info('[TT-Card] Replacing previous version', window.__TT_CARD_VER); } catch(_){} }
  window.__TT_CARD_VER = '2.2.0';

  function has(obj, path) { var cur=obj; for (var i=0;i<path.length;i++){ if(!cur||!(path[i] in cur)) return false; cur=cur[path[i]]; } return true; }
  function get(obj, path, defVal) { var cur=obj; for (var i=0;i<path.length;i++){ if(!cur||!(path[i] in cur)) return defVal; cur=cur[path[i]]; } return cur; }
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
    constructor(){ super(); this._config=null; this._hass=null; this._stats=null; this._lastFetch=0; }

    static getConfigElement(){ try { return document.createElement('temperature-thermometer-card-editor'); } catch(e) { return document.createElement('div'); } }
    static getStubConfig(hass, entities){ var guess=(entities&&entities.find(function(e){return e.indexOf('sensor.')===0;}))||'sensor.example_temperature'; return { entity: guess, title: 'Temperature' }; }

    setConfig(config){
      if (!config || !config.entity) throw new Error('Required: entity');
      var defaults={
        title:'Temperature', unit:undefined, precision:1, show_table:true,
        sections:['daily','monthly','yearly'], stats_interval:300, theme_colors:{},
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
      this._config = merged;
      if (!this._card) this._build();
      this._applyStatic();
      if (this._hass) this._update();
    }

    set hass(hass){ this._hass=hass; if (!this._card) this._build(); this._update(); }
    getCardSize(){ return 5; }

    _build(){
      var card = document.createElement('ha-card');
      var css = document.createElement('style');
      var cssParts = [];
      cssParts.push('.wrap{display:grid;grid-template-columns:auto auto 1fr;gap:16px;align-items:center;padding:12px 16px 16px;}');
      cssParts.push('.thermo{display:flex;flex-direction:column;align-items:center;}');
      cssParts.push('.svg{width:60px;height:180px;}');
      cssParts.push('.value{font-weight:700;text-align:right;white-space:nowrap;}');
      cssParts.push('.table{width:100%;}');
      cssParts.push('.head,.row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;padding:6px 0;align-items:center;}');
      cssParts.push('.head{font-weight:600;opacity:.8;border-bottom:1px solid var(--divider-color);}');
      cssParts.push('.row .max{color:var(--error-color);font-weight:600;}');
      cssParts.push('.row .min{color:var(--primary-color);font-weight:600;}');
      cssParts.push('.err{color:var(--error-color);padding:0 16px 12px;}');
      cssParts.push('.banner{position:absolute;top:6px;right:8px;font-size:.70rem;opacity:.6;}');
      css.textContent = cssParts.join('\n');

      var wrap = document.createElement('div'); wrap.className='wrap';

      // Value (left column)
      var valueBox = document.createElement('div'); valueBox.className='value'; valueBox.textContent='—';

      // SVG thermometer (middle column)
      var thermo = document.createElement('div'); thermo.className='thermo';
      var svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('class','svg'); svg.setAttribute('viewBox','0 0 60 180'); svg.setAttribute('preserveAspectRatio','xMidYMid meet');
      var defs = document.createElementNS(svg.namespaceURI,'defs');
      var clip = document.createElementNS(svg.namespaceURI,'clipPath'); clip.setAttribute('id','ttc-clip');
      var clipRect = document.createElementNS(svg.namespaceURI,'rect'); clipRect.setAttribute('x','20'); clipRect.setAttribute('y','8'); clipRect.setAttribute('width','20'); clipRect.setAttribute('height','140'); clipRect.setAttribute('rx','10'); clipRect.setAttribute('ry','10');
      clip.appendChild(clipRect); defs.appendChild(clip); svg.appendChild(defs);
      var tube = document.createElementNS(svg.namespaceURI,'rect'); tube.setAttribute('x','20'); tube.setAttribute('y','8'); tube.setAttribute('width','20'); tube.setAttribute('height','140'); tube.setAttribute('rx','10'); tube.setAttribute('ry','10'); tube.setAttribute('fill','white'); tube.setAttribute('stroke','var(--secondary-text-color)'); tube.setAttribute('stroke-width','3'); svg.appendChild(tube);
      var g = document.createElementNS(svg.namespaceURI,'g'); g.setAttribute('clip-path','url(#ttc-clip)');
      var fill = document.createElementNS(svg.namespaceURI,'rect'); fill.setAttribute('class','fill'); fill.setAttribute('x','21'); fill.setAttribute('y','148'); fill.setAttribute('width','18'); fill.setAttribute('height','0'); fill.setAttribute('fill','var(--accent-color)'); g.appendChild(fill); svg.appendChild(g);
      var bulb = document.createElementNS(svg.namespaceURI,'circle'); bulb.setAttribute('cx','30'); bulb.setAttribute('cy','158'); bulb.setAttribute('r','18'); bulb.setAttribute('fill','var(--error-color)'); bulb.setAttribute('stroke','white'); bulb.setAttribute('stroke-width','3'); svg.appendChild(bulb);
      thermo.appendChild(svg);

      // Right: table + error
      var right = document.createElement('div');
      right.innerHTML = '<div class="table">' +
        '<div class="head"><div></div><div>Max</div><div>Min</div></div>' +
        '<div class="body"></div>' +
        '</div>' +
        '<div class="err" style="display:none"></div>';

      // Banner
      var banner = document.createElement('div'); banner.className='banner'; banner.style.display='none'; banner.textContent='';

      wrap.appendChild(valueBox); wrap.appendChild(thermo); wrap.appendChild(right);
      card.appendChild(css); card.appendChild(wrap); card.appendChild(banner);

      this._card = card;
      this._valueEl = valueBox; this._fillEl = fill; this._tubeEl = tube; this._errEl = right.querySelector('.err'); this._tbody = right.querySelector('.body'); this._banner = banner;
      this.appendChild(card);
    }

    _applyStatic(){
      try { this._card.setAttribute('header', this._config.title||''); } catch(_){ }
      var fs = this._config.font_sizes || { value_rem:1.6, table_rem:1.0, title_rem:1.0 };
      this._valueEl.style.fontSize = (fs.value_rem||1.6)+'rem';
      this._tbody.parentElement.style.fontSize = (fs.table_rem||1.0)+'rem';
      if ((this._config.value_position||'left') !== 'left'){
        this._card.querySelector('.wrap').style.gridTemplateColumns = 'auto 1fr';
        var thermoIndex = 1;
        var wrap = this._card.querySelector('.wrap');
        wrap.removeChild(this._valueEl);
        wrap.insertBefore(this._valueEl, wrap.children[thermoIndex+1]);
        this._valueEl.style.textAlign = 'center';
      }
      var colors = this._config.theme_colors || {};
      if (colors.tube) this._tubeEl.setAttribute('stroke', colors.tube);
      if (this._config.debug_banner){
        this._banner.style.display='';
        this._banner.textContent = 'TT-Card '+(window.__TT_CARD_VER||'')+' • '+(this._config.entity||'');
      } else {
        this._banner.style.display='none';
      }
    }

    async _update(){
      if (!this._hass || !this._config) return;
      var entId = this._config.entity;
      var st = has(this._hass,['states',entId]) ? this._hass.states[entId] : null;
      var val = st ? Number(st.state) : NaN;
      var unit = (this._config.unit!==undefined) ? this._config.unit : (st && st.attributes && st.attributes.unit_of_measurement ? st.attributes.unit_of_measurement : '');
      this._valueEl.textContent = (isNaN(val)?'—':this._format(val)) + ' ' + unit;

      var minT = Number(this._config.scale_min); if (isNaN(minT)) minT = -20;
      var maxT = Number(this._config.scale_max); if (isNaN(maxT)) maxT = 40;
      if (maxT <= minT) maxT = minT + 1;
      var tclamped = isNaN(val) ? (minT+maxT)/2 : Math.max(minT, Math.min(maxT, val));
      var pct = (tclamped - minT)/(maxT - minT);
      var TUBE_TOP=8, TUBE_H=140; var fillH = TUBE_H*pct, fillY = (TUBE_TOP+TUBE_H)-fillH;
      this._fillEl.setAttribute('y', String(fillY)); this._fillEl.setAttribute('height', String(fillH));

      var colors = this._config.theme_colors || {};
      if (this._config.color_mode === 'static' && colors.fill){
        this._fillEl.setAttribute('fill', colors.fill);
      } else {
        var opt = Number(this._config.optimum); if (isNaN(opt)) opt = 20;
        var col = spectrumColor(tclamped, minT, maxT, opt);
        this._fillEl.setAttribute('fill', col);
      }

      var interval = (this._config.stats_interval||300)*1000;
      if (!this._stats || !this._lastFetch || (Date.now()-this._lastFetch)>interval){
        try { await this._fetchAllStats(); this._renderTable(unit); this._hideErr(); }
        catch(e){ console.error(e); this._showErr(e&&e.message?e.message:String(e)); }
      }
    }

    _format(v){ var p=(this._config.precision!==undefined?this._config.precision:1); return Number(v).toFixed(p); }

    async _fetchAllStats(){
      var now=new Date();
      // Daily: start of today
      var d0=new Date(now.getFullYear(),now.getMonth(),now.getDate());
      // Monthly: start of month
      var d1=new Date(now.getFullYear(),now.getMonth(),1);
      // Yearly: start of year
      var d2=new Date(now.getFullYear(),0,1);

      var r = await Promise.all([
        this._fetchMinMax(d0, now), // Daily
        this._fetchMinMax(d1, now), // Monthly
        this._fetchMinMax(d2, now)  // Yearly
      ]);
      this._stats = { daily:r[0], monthly:r[1], yearly:r[2] };
      this._lastFetch=Date.now();
    }

    // Hybrid fetcher: Uses short-term history for recent days, and Long Term Stats (LTS) for older data
    async _fetchMinMax(start, end){
      var ent = this._config.entity;
      // If start date is older than 48 hours, use Long Term Statistics (WebSocket)
      // Standard history usually only keeps ~10 days, so querying Year/Month requires LTS.
      var isLongTerm = (Date.now() - start.getTime()) > (48 * 60 * 60 * 1000);

      if (isLongTerm) {
        try {
          // We use 'hour' period to get decent granularity for min/max aggregation
          var stats = await this._hass.callWS({
            type: 'recorder/statistics_during_period',
            start_time: start.toISOString(),
            end_time: end.toISOString(),
            statistic_ids: [ent],
            period: 'hour',
            types: ['min', 'max']
          });
          var data = stats[ent];
          if (!data || data.length === 0) return { min: undefined, max: undefined };

          var min = Infinity, max = -Infinity;
          for (var i=0; i<data.length; i++){
            var s = data[i];
            if (s.min !== null && s.min < min) min = s.min;
            if (s.max !== null && s.max > max) max = s.max;
          }
          return {
            min: (min === Infinity ? undefined : min),
            max: (max === -Infinity ? undefined : max)
          };
        } catch(e) {
            console.warn('[TT-Card] LTS fetch failed, falling back/empty', e);
            return { min: undefined, max: undefined };
        }
      } else {
        // Short term history (REST API) - more precise for "Today"
        var path='history/period/'+start.toISOString()+'?filter_entity_id='+encodeURIComponent(ent)+'&end_time='+encodeURIComponent(end.toISOString())+'&minimal_response=1&no_attributes=1';
        var data = await this._hass.callApi('GET', path);
        var series = (data && data[0]) ? data[0] : [];
        var min=Infinity, max=-Infinity, v;
        for (var i=0;i<series.length;i++){
            v=Number(series[i].state);
            if(!isNaN(v)){ if(v<min) min=v; if(v>max) max=v; }
        }
        if (min===Infinity) min=undefined; if (max===-Infinity) max=undefined;
        return { min:min, max:max };
      }
    }

    _renderTable(unit){
      var body=this._tbody; if(!body) return; body.innerHTML='';
      var order=this._config.sections||['daily','monthly','yearly'];
      var labels=this._labels();
      for(var i=0;i<order.length;i++){
        var key=order[i]; var s=this._stats?this._stats[key]:null; if(!s) continue;
        var row=document.createElement('div'); row.className='row';
        row.innerHTML='<div>'+(labels[key]||key)+'</div><div class="max">'+(s.max!==undefined?this._format(s.max):'—')+' '+unit+'</div><div class="min">'+(s.min!==undefined?this._format(s.min):'—')+' '+unit+'</div>';
        body.appendChild(row);
      }
    }

    _labels(){
      var lang=String(get(this._hass,['language'],'en')).toLowerCase();
      var cs=(lang.indexOf('cs')===0);
      return cs?{daily:'Denní',monthly:'Měsíční',yearly:'Roční'}:{daily:'Daily',monthly:'Monthly',yearly:'Yearly'};
    }

    _showErr(m){ if(!this._errEl) return; this._errEl.textContent=m||''; this._errEl.style.display=m?'':'none'; }
    _hideErr(){ this._showErr(''); }
  }

  class TemperatureThermometerCardEditor extends HTMLElement {
    constructor(){ super(); this._config={}; this._hass=null; this._root=null; this._form=null; }
    setConfig(cfg){ this._config=Object.assign({},cfg||{}); this._render(); }
    set hass(h){ this._hass=h; if(this._form) this._form.hass=h; }
    _schema(){ return [
      { name:'entity', selector:{ entity:{ domain:'sensor' } } },
      { name:'title', selector:{ text:{} } },
      { name:'unit', selector:{ text:{} } },
      { name:'precision', selector:{ number:{ min:0, max:3, mode:'box' } } },
      { name:'show_table', selector:{ boolean:{} } },
      { name:'sections', selector:{ select:{ multiple:true, mode:'list', options:[ {value:'daily',label:'Daily'},{value:'monthly',label:'Monthly'},{value:'yearly',label:'Yearly'} ] } } },
      { name:'stats_interval', selector:{ number:{ min:60, max:3600, step:60, mode:'slider' } } },
      { name:'font_sizes', selector:{ object:{} } },
      { name:'value_position', selector:{ select:{ options:[ {value:'left',label:'Left of thermometer'}, {value:'below',label:'Below thermometer'} ] } } },
      { name:'scale_min', selector:{ number:{ min:-100, max:100, mode:'box' } } },
      { name:'scale_max', selector:{ number:{ min:-100, max:100, mode:'box' } } },
      { name:'optimum', selector:{ number:{ min:-50, max:100, mode:'box' } } },
      { name:'color_mode', selector:{ select:{ options:[ {value:'spectrum',label:'Spectrum'}, {value:'static',label:'Static (theme_colors.fill)'} ] } } },
      { name:'theme_colors', selector:{ object:{} } },
      { name:'debug_banner', selector:{ boolean:{} } }
    ]; }
    _render(){ if(!this._root){ this._root=this.attachShadow({mode:'open'}); } this._root.innerHTML=''; var form=document.createElement('ha-form'); form.hass=this._hass; form.data=this._config; form.schema=this._schema(); var self=this; form.addEventListener('value-changed', function(ev){ if(!ev.detail||!ev.detail.value) return; self._config=ev.detail.value; self.dispatchEvent(new CustomEvent('config-changed',{detail:{config:self._config}})); }); this._root.appendChild(form); }
  }

  try { if (!customElements.get(CARD_TAG)) customElements.define(CARD_TAG, TemperatureThermometerCard); } catch(e) { console.error('[TT-Card] Failed to define custom element:', e); }
  try { if (!customElements.get(CARD_TAG+'-editor')) customElements.define(CARD_TAG+'-editor', TemperatureThermometerCardEditor); } catch(e) { }
  try { window.customCards = window.customCards || []; window.customCards.push({ type:CARD_TAG, name:'Thermometer (Min/Max)', description:'Thermometer with daily/monthly/yearly min & max.' }); } catch(_){ }
  try { console.info('[TT-Card] Loaded', window.__TT_CARD_VER); } catch(_){ }
})();