import {AIRPORTS,normalizeFlights,normalizeAdsb,normalizeWeather,summarize} from './model.mjs';
const cache=new Map(),pending=new Map();
async function cached(key,ttl,loader){const old=cache.get(key);if(old&&Date.now()-old.at<ttl)return old.value;if(pending.has(key))return pending.get(key);const task=loader().then(value=>{cache.set(key,{at:Date.now(),value});return value;}).finally(()=>pending.delete(key));pending.set(key,task);return task;}
async function json(url,fetcher,timeout=10000){const r=await fetcher(url,{headers:{'User-Agent':'SutirthFlightWeather/1.0','Accept':'application/json'},signal:AbortSignal.timeout(timeout)});if(!r.ok){const e=new Error(`Provider HTTP ${r.status}`);e.status=r.status;throw e;}return r.json();}
export async function fetchWeather(fetcher=fetch,now=new Date()){
 const params=new URLSearchParams({latitude:AIRPORTS.map(a=>a.lat).join(','),longitude:AIRPORTS.map(a=>a.lon).join(','),current:'temperature_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m',hourly:'temperature_2m,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m,visibility',forecast_days:'2',timezone:'UTC',wind_speed_unit:'kmh'});
 const raw=await json('https://api.open-meteo.com/v1/forecast?'+params,fetcher);
 if(!Array.isArray(raw)||raw.length!==AIRPORTS.length)throw new Error('Incomplete airport weather');
 return {fetchedAt:now.toISOString(),airports:raw.map((r,i)=>normalizeWeather(r,AIRPORTS[i],now))};
}
function assertFreshSnapshot(data,now){const age=now.getTime()-Date.parse(data.sourceAt);if(age>1200000||age< -120000)throw new Error('Aircraft provider snapshot is not current');}
export async function fetchFlights(airport,fetcher=fetch,now=new Date()){
 const latSpan=100/111.2,lonSpan=100/(111.2*Math.cos(airport.lat*Math.PI/180));
 const params=new URLSearchParams({lamin:airport.lat-latSpan,lamax:airport.lat+latSpan,lomin:airport.lon-lonSpan,lomax:airport.lon+lonSpan});
 try{
  const data=normalizeFlights(await json('https://opensky-network.org/api/states/all?'+params,fetcher,5000),airport);
  assertFreshSnapshot(data,now);return {...data,provider:'OpenSky Network',fetchedAt:now.toISOString()};
 }catch(primaryError){
  try{const raw=await json(`https://api.adsb.lol/v2/point/${airport.lat}/${airport.lon}/54.1`,fetcher);const data=normalizeAdsb(raw,airport);assertFreshSnapshot(data,now);return {...data,fetchedAt:now.toISOString()};}
  catch{throw primaryError;}
 }
}
export async function buildDashboard(icao,{fetcher=fetch,now=new Date(),useCache=false}={}){
 const airport=AIRPORTS.find(a=>a.icao===icao);if(!airport)throw new Error('Unsupported airport');
 const [w,f]=await Promise.allSettled([
  useCache?cached('weather',300000,()=>fetchWeather(fetcher,now)):fetchWeather(fetcher,now),
  useCache?cached('flights-'+icao,600000,()=>fetchFlights(airport,fetcher,now)):fetchFlights(airport,fetcher,now)
 ]);
 if(w.status==='rejected'&&f.status==='rejected')throw new Error('Both data providers unavailable');
 const weather=w.status==='fulfilled'?w.value:null,airspace=f.status==='fulfilled'?f.value:null;
 const flightFailure=f.status==='rejected'?(f.reason?.status===429?'rate_limit':[401,403].includes(f.reason?.status)?'access_denied':f.reason?.name==='TimeoutError'?'timeout':'provider_error'):null;
 const current=weather?.airports.find(a=>a.airport===icao)?.current||null;
 return {airport,airports:AIRPORTS,generatedAt:now.toISOString(),weather,airspace,summary:airspace?summarize(airspace.flights,current):null,issues:[...(weather?[]:[{source:'weather',message:'Open-Meteo is unavailable. Weather and forecast are not shown.'}]),...(airspace?[]:[{source:'flights',code:flightFailure,message:f.reason?.status===429?'Aircraft providers are unavailable or quota-limited. Weather is available; the next refresh will retry.':flightFailure==='timeout'?'Aircraft providers timed out or are unavailable. Weather remains available; the next refresh will retry.':'Aircraft providers are unavailable. No simulated aircraft are substituted.'}])],refreshSeconds:300,flightCacheSeconds:600,sources:[{name:airspace?.provider||'OpenSky Network / adsb.lol',url:airspace?.fallback?'https://www.adsb.lol/':'https://opensky-network.org/',detail:airspace?.fallback?'Aircraft data © adsb.lol contributors, ODbL 1.0. Received positions, not flight schedules.':'Received aircraft state vectors; not flight schedules.'},{name:'Open-Meteo',url:'https://open-meteo.com/',detail:'Model-based weather at airport coordinates, CC BY 4.0.'}]};
}
export function getDashboard(icao){return buildDashboard(icao,{useCache:true});}
