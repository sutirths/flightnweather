import {AIRPORTS,classify,summarize,condition} from './model.mjs';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const value=(v,d=0)=>v===null||v===undefined?'—':Number(v).toLocaleString(undefined,{maximumFractionDigits:d});
const glyph=c=>c===0?'☀':c>=95?'ϟ':c>=51&&c<=67||c>=80&&c<=82?'☂':'☁';
const airportFromUrl=()=>{const code=new URL(location.href).searchParams.get('airport');return AIRPORTS.some(a=>a.icao===code)?code:'KDFW';};
let airport=airportFromUrl(),data=null,selected=null,request=0,controller=null,failed=false,pendingAirport=null;
function syncUrl(mode='replace'){const url=new URL(location.href);url.searchParams.set('airport',airport);history[mode==='push'?'pushState':'replaceState']({},'',url);}
function localTime(s,opts={hour:'numeric',minute:'2-digit'}){return s?new Intl.DateTimeFormat(undefined,{...opts,timeZone:data?.airport.zone||'America/Chicago'}).format(new Date(s)):'—';}
function thresholds(){return {wind:Number($('#wind-threshold').value),rain:Number($('#rain-threshold').value)};}
function weather(){return data?.weather?.airports.find(w=>w.airport===airport)||null;}
function visibleFlights(){const q=$('#search').value.trim().toLowerCase();return(data?.airspace?.flights||[]).filter(f=>(!$('#airborne-only').checked||!f.onGround)&&`${f.callsign} ${f.id}`.toLowerCase().includes(q));}
function selectAirportButtons(){$$('[data-airport]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.airport===airport));b.toggleAttribute('data-loading',b.dataset.airport===pendingAirport);});}
function showNotice(message){$('#notice').textContent=message;$('#notice').hidden=!message;}
function setFreshness(){
 if(!data||pendingAirport)return;
 const flightAge=data.airspace?Math.max(0,Math.round((Date.now()-Date.parse(data.airspace.sourceAt))/60000)):null;
 const weatherAge=weather()?Math.max(0,Math.round((Date.now()-Date.parse(weather().current.time))/60000)):null;
 $('#status').textContent=`${failed?'Refresh unavailable · last loaded snapshot':data.issues.length?'Partial feed available':'Sources connected'} · ${data.airspace?.provider||'aircraft'} ${flightAge===null?'unavailable':`${flightAge} min old`} · weather ${weatherAge===null?'unavailable':`${weatherAge} min old`}`;
 $('#flight-age').textContent=flightAge===null?'Aircraft feed unavailable':`${flightAge} min old · ${data.airspace.provider} · ${data.airport.zone}`;
 if(!failed&&!data.issues.length&&(flightAge>20||weatherAge>120))showNotice('One source timestamp is older than expected. Treat this as an older snapshot, not a fresh live reading.');
}
function render(){
 if(!data)return;
 selectAirportButtons();$('#airport-label').textContent=data.airport.iata;
 $('#coordinates').textContent=`${data.airport.lat.toFixed(4)}° N / ${Math.abs(data.airport.lon).toFixed(4)}° W`;
 renderWeather();renderAircraft();renderNetwork();renderForecast();setFreshness();$('#download').disabled=false;
}
function renderWeather(){
 const w=weather(),c=w?.current;
 $('#temperature').textContent=value(c?.temperature,1);$('#wind').textContent=value(c?.wind,1);$('#gust').textContent=value(c?.gust,1);$('#rain').textContent=value(c?.precipitation,1);$('#cloud').textContent=value(c?.cloud);
 $('#condition').textContent=w?condition(c.code):'Weather feed unavailable';$('#weather-glyph').textContent=w?glyph(c.code):'—';
 $('#wind-needle').style.transform=`rotate(${c?.direction||0}deg)`;$('#wind-bearing').textContent=c?.direction===null||c?.direction===undefined?'Unknown':`${value(c.direction)}°`;
 $('#weather-time').textContent=c?`Model time: ${localTime(c.time,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})} · ${data.airport.zone}`:'No model weather available.';
 const s=data.airspace?summarize(data.airspace.flights,c,thresholds()):null,flag=classify(c,thresholds());
 $('#airborne-count').textContent=s?value(s.airborne):'—';$('#ground-count').textContent=s?value(s.onGround):'—';$('#exposure-count').textContent=s?value(s.flagged):'—';
 $('#weather-state').className='weather-state '+flag.level;$('#weather-state').textContent=flag.label+(flag.reasons.length?' · '+flag.reasons.join(' / '):'');
 $('#flight-time').textContent=data.airspace?localTime(data.airspace.sourceAt):'—';
}
function renderAircraft(){
 const list=visibleFlights();
 if(selected&&!list.some(f=>f.id===selected))selected=null;
 const markers=list.map(f=>{
  const x=340+(f.lon-data.airport.lon)*111.2*Math.cos(data.airport.lat*Math.PI/180)*2.2,y=260-(f.lat-data.airport.lat)*111.2*2.2;
  return `<g class="plane ${f.onGround?'ground':''} ${selected===f.id?'selected':''}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${f.heading||0})" tabindex="0" role="button" aria-pressed="${selected===f.id}" aria-label="Inspect ${esc(f.callsign)}" data-flight="${esc(f.id)}"><title>${esc(f.callsign)} · ${value(f.altitudeFt)} ft · ${value(f.speedKnots)} kt</title><circle class="plane-hit" r="14"/><path d="M0 -8L2 -2L8 2L8 4L2 2L1 6L4 8L4 9L0 8L-4 9L-4 8L-1 6L-2 2L-8 4L-8 2L-2 -2Z"/></g>`;
 }).join('');
 $('#aircraft-markers').innerHTML=markers;$('#radar-empty').hidden=!!list.length;
 $('#radar-empty').textContent=data.airspace?'No aircraft match this view in the provider snapshot.':'Aircraft feed unavailable. Weather remains independently available.';
 const filtered=list;
 $('#traffic').innerHTML=filtered.map(f=>`<tr class="${selected===f.id?'selected':''}"><td><button aria-pressed="${selected===f.id}" data-flight="${esc(f.id)}">${esc(f.callsign)}<small>${esc(f.id.toUpperCase())}</small></button></td><td>${value(f.altitudeFt)} ft</td><td>${value(f.speedKnots)} kt</td><td>${value(f.distanceKm,1)} km</td><td>${f.onGround?'Ground':f.verticalRate>1?'Climbing':f.verticalRate< -1?'Descending':'Airborne'}</td></tr>`).join('')||`<tr><td colspan="5">${data.airspace?'No aircraft match your filters.':'Aircraft feed unavailable. No synthetic flight records are shown.'}</td></tr>`;
 $('#traffic-summary').textContent=data.airspace?`${filtered.length} shown · ${data.airspace.flights.length} within 100 km · ${data.airspace.excluded} stale/invalid positions excluded`:'Awaiting aircraft feed';
 renderSelected();
}
function renderSelected(){
 const f=data.airspace?.flights.find(f=>f.id===selected);
 $('#aircraft-detail').innerHTML=f?`<div class="details-line"><strong>${esc(f.callsign)}</strong><span class="eyebrow">${esc(f.id.toUpperCase())} / ${esc(f.country)}</span></div><div class="details-data"><span>ALT <b>${value(f.altitudeFt)} ft</b></span><span>SPD <b>${value(f.speedKnots)} kt</b></span><span>HDG <b>${value(f.heading)}°</b></span><span>RANGE <b>${value(f.distanceKm,1)} km</b></span></div><p>Position ${localTime(f.positionAt)} · ${f.lat.toFixed(4)}, ${f.lon.toFixed(4)}. Origin country is aircraft registration, not the flight’s departure airport.</p>`:'<span class="eyebrow">PICK AN AIRCRAFT</span><p>Click a marker or a row below to inspect its position, altitude and speed.</p>';
}
function renderNetwork(){
 $('#airport-weather').innerHTML=AIRPORTS.map(a=>{const w=data.weather?.airports.find(w=>w.airport===a.icao),c=w?.current,flag=classify(c,thresholds());return `<button class="airport-condition ${a.icao===airport?'active':''}" data-network="${a.icao}" aria-label="Explore ${esc(a.name)}"><div><h3>${a.iata}</h3><span class="weather-symbol" aria-hidden="true">${w?glyph(c.code):'—'}</span></div><span class="temp">${value(c?.temperature,1)}°</span><p>${esc(w?condition(c.code):'Weather unavailable')}<br>Wind ${value(c?.wind,1)} km/h<br>Precip. ${value(c?.precipitation,1)} mm</p><span class="flag ${flag.level}">${flag.label}</span></button>`;}).join('');
}
function renderForecast(){
 const w=weather();$('#hour-slider').disabled=!w?.hours.length;
 if(!w?.hours.length){$('#forecast-time').textContent='Forecast unavailable';$('#forecast-date').textContent='HOURLY FORECAST';$('#timeline-start').textContent='—';$('#timeline-end').textContent='—';$('#forecast-note').textContent='No hourly forecast available from the weather provider.';['forecast-wind','forecast-probability','forecast-temp'].forEach(id=>$('#'+id).textContent='—');['chart-line','chart-area'].forEach(id=>$('#'+id).setAttribute('d',''));$('#chart-grid').innerHTML='';$('#chart-labels').innerHTML='';$('#chart-dot').setAttribute('visibility','hidden');$('#chart-cursor').setAttribute('visibility','hidden');return;}
 const hours=w.hours;$('#hour-slider').max=hours.length-1;
 const index=Math.min(Number($('#hour-slider').value),hours.length-1),hour=hours[index];
 $('#forecast-time').textContent=localTime(hour.time);$('#forecast-date').textContent=localTime(hour.time,{weekday:'long',month:'short',day:'numeric'}).toUpperCase();
 $('#forecast-wind').textContent=value(hour.wind,1)+' km/h';$('#forecast-probability').textContent=value(hour.rainProbability)+'%';$('#forecast-temp').textContent=value(hour.temperature,1)+'°C';
 const max=Math.max(20,...hours.map(h=>h.wind||0))*1.15;
 const xy=(h,i)=>[25+i/(hours.length-1||1)*950,170-(h.wind||0)/max*145];
 const points=hours.map(xy),valid=hours.map(h=>h.wind!==null);
 let line='';for(let i=0;i<points.length;i++)if(valid[i])line+=`${i===0||!valid[i-1]?'M':'L'}${points[i].join(',')} `;
 $('#chart-line').setAttribute('d',line);$('#chart-area').setAttribute('d',valid.every(Boolean)?`M25,170 ${points.map(p=>'L'+p.join(',')).join(' ')} L975,170Z`:'');
 $('#chart-grid').innerHTML=[0,.5,1].map(v=>{const y=170-v*145;return `<line x1="25" y1="${y}" x2="975" y2="${y}"/><text x="25" y="${y-7}">${Math.round(max*v)} KM/H</text>`;}).join('');
 $('#chart-labels').innerHTML=hours.map((h,i)=>i%6===0||i===hours.length-1?`<text x="${points[i][0]}" y="196" text-anchor="${i===0?'start':i===hours.length-1?'end':'middle'}">${esc(localTime(h.time,{hour:'numeric'}))}</text>`:'').join('');
 $('#chart-cursor').setAttribute('x1',points[index][0]);$('#chart-cursor').setAttribute('x2',points[index][0]);$('#chart-cursor').setAttribute('visibility','visible');$('#chart-dot').setAttribute('cx',points[index][0]);$('#chart-dot').setAttribute('cy',points[index][1]);$('#chart-dot').setAttribute('visibility',valid[index]?'visible':'hidden');
 $('#forecast-chart').setAttribute('aria-label',`Wind forecast. Selected ${localTime(hour.time)}: ${value(hour.wind,1)} kilometers per hour.`);
 $('#hour-slider').setAttribute('aria-valuetext',`${localTime(hour.time)}, wind ${value(hour.wind,1)} kilometers per hour`);
 $('#timeline-start').textContent=localTime(hours[0].time,{hour:'numeric'});$('#timeline-end').textContent=localTime(hours.at(-1).time,{hour:'numeric'});
 $('#forecast-note').textContent=`Forecast precipitation: ${value(hour.precipitation,1)} mm. Visibility: ${hour.visibility===null?'unavailable':value(hour.visibility/1000,1)+' km'}. Forecast weather only; aircraft positions remain the current snapshot.`;
}
async function load(next=airport,{historyMode='replace'}={}){
 if(document.hidden)return;
 const id=++request;controller?.abort();const active=new AbortController();controller=active;const timeout=setTimeout(()=>active.abort(),30000);
 pendingAirport=next;selectAirportButtons();$('#explorer').setAttribute('aria-busy','true');$('#refresh').disabled=true;$('#status').textContent=`Loading ${next.slice(1)} airspace and weather…${data?' Current view stays on '+airport.slice(1)+'.':''}`;
 try{
  const r=await fetch('/api/flight-weather?airport='+encodeURIComponent(next),{signal:active.signal,cache:'no-cache'});if(!r.ok)throw new Error('Feed unavailable');
  const d=await r.json();if(d.airport?.icao!==next||!Array.isArray(d.issues)||(!d.airspace&&!d.weather))throw new Error('Invalid response');if(id!==request)return;
  const changed=airport!==next;data=d;airport=d.airport.icao;pendingAirport=null;failed=false;if(changed){selected=null;$('#hour-slider').value=0;$('#search').value='';}
  syncUrl(historyMode);showNotice(d.issues.map(i=>i.message).join(' '));render();
 }catch(e){
  if(id!==request)return;pendingAirport=null;failed=true;selectAirportButtons();
  if(data){syncUrl();setFreshness();}else{$('#status').textContent='Live providers unavailable';$('#radar-empty').textContent='No live snapshot available. Please retry.';$('#traffic').innerHTML='<tr><td colspan="5">Live feed unavailable.</td></tr>';}
  showNotice(data?`Could not refresh ${next.slice(1)}. Showing the last loaded ${data.airport.iata} snapshot. We’ll retry automatically.`:'The live providers could not be reached. No demo data is substituted. Please try Refresh feeds.');
 }finally{clearTimeout(timeout);if(id===request){$('#refresh').disabled=false;$('#explorer').setAttribute('aria-busy','false');}}
}
$$('[data-airport]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.airport!==airport||pendingAirport)load(b.dataset.airport,{historyMode:'push'});}));
$('#airport-weather').addEventListener('click',e=>{const b=e.target.closest('[data-network]');if(b){load(b.dataset.network,{historyMode:'push'});$('#explorer').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}});
function pick(e){const b=e.target.closest('[data-flight]');if(!b)return;selected=b.dataset.flight;$$('[data-flight]').forEach(el=>{const active=el.dataset.flight===selected;el.setAttribute('aria-pressed',String(active));(el.closest('tr')||el).classList.toggle('selected',active);});renderSelected();}
$('#radar').addEventListener('click',pick);$('#radar').addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)&&e.target.closest('[data-flight]')){e.preventDefault();pick(e);}});$('#traffic').addEventListener('click',pick);
$('#airborne-only').addEventListener('change',()=>{if(data)renderAircraft();});$('#search').addEventListener('input',()=>{if(data)renderAircraft();});$('#hour-slider').addEventListener('input',renderForecast);
function updateThresholds(){$('#wind-threshold-value').value=thresholds().wind+' km/h';$('#rain-threshold-value').value=thresholds().rain.toFixed(1)+' mm';if(data){renderWeather();renderNetwork();}}
$('#wind-threshold').addEventListener('input',updateThresholds);$('#rain-threshold').addEventListener('input',updateThresholds);$('#reset-thresholds').addEventListener('click',()=>{$('#wind-threshold').value=30;$('#rain-threshold').value=.1;updateThresholds();});
$('#refresh').addEventListener('click',()=>load());$('#download').addEventListener('click',()=>{const blob=new Blob([JSON.stringify({...data,explorationThresholds:thresholds(),summary:data.airspace?summarize(data.airspace.flights,weather()?.current,thresholds()):null},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`flight-weather-${airport}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
setInterval(()=>{if(!pendingAirport)load();},300000);setInterval(setFreshness,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!pendingAirport)load();});window.addEventListener('popstate',()=>load(airportFromUrl()));$('#airport-label').textContent=airport.slice(1);selectAirportButtons();load();
