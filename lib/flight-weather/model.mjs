export const AIRPORTS=[
 {icao:'KDFW',iata:'DFW',name:'Dallas / Fort Worth',lat:32.8998,lon:-97.0403,zone:'America/Chicago'},
 {icao:'KJFK',iata:'JFK',name:'New York · JFK',lat:40.6413,lon:-73.7781,zone:'America/New_York'},
 {icao:'KORD',iata:'ORD',name:'Chicago · O’Hare',lat:41.9742,lon:-87.9073,zone:'America/Chicago'},
 {icao:'KLAX',iata:'LAX',name:'Los Angeles',lat:33.9416,lon:-118.4085,zone:'America/Los_Angeles'},
 {icao:'KATL',iata:'ATL',name:'Atlanta · Hartsfield–Jackson',lat:33.6407,lon:-84.4277,zone:'America/New_York'}
];
const rad=x=>x*Math.PI/180;
export function distanceKm(lat1,lon1,lat2,lon2){const a=Math.sin(rad(lat2-lat1)/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(rad(lon2-lon1)/2)**2;return 6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(Math.max(0,1-a)));}
const num=x=>typeof x==='number'&&Number.isFinite(x)?x:null;
export function condition(code){if(code===null)return 'Unknown';if(code===0)return 'Clear sky';if(code<=3)return 'Cloud cover';if([45,48].includes(code))return 'Fog';if(code>=95)return 'Thunderstorm';if(code>=71&&code<=77||code>=85&&code<=86)return 'Snow';if(code>=51&&code<=67||code>=80&&code<=82)return 'Rain';return 'Variable conditions';}
export function classify(weather,{wind=30,rain=.1}={}){
 if(!weather||!Number.isFinite(weather.wind)||!Number.isFinite(weather.precipitation))return {level:'unknown',label:'Insufficient data',reasons:[]};
 const reasons=[];
 if(weather.wind>=wind)reasons.push(`Wind ≥ ${wind} km/h`);
 if(weather.precipitation>=rain)reasons.push(`Precipitation ≥ ${rain} mm`);
 if([65,75,95,96,99].includes(weather.code))reasons.push('Severe weather code');
 return {level:reasons.length?'flagged':'clear',label:reasons.length?'Weather flagged':'Below thresholds',reasons};
}
export function normalizeFlights(raw,airport){
 if(!Number.isFinite(raw?.time)||raw.time<=0||!(raw.states===null||Array.isArray(raw.states)))throw new Error('Invalid aircraft feed');
 const seen=new Set();let excluded=0;
 const flights=[];
 for(const s of raw.states||[]){
  if(!Array.isArray(s)||s.length<17||typeof s[0]!=='string'||!Number.isFinite(s[5])||!Number.isFinite(s[6])||!Number.isFinite(s[3])||raw.time-s[3]>120||s[3]>raw.time+30||Math.abs(s[6])>90||Math.abs(s[5])>180){excluded++;continue;}
  const distance=distanceKm(airport.lat,airport.lon,s[6],s[5]);
  if(distance>100||seen.has(s[0]))continue;seen.add(s[0]);
  flights.push({id:s[0],callsign:typeof s[1]==='string'?s[1].trim()||s[0].toUpperCase():s[0].toUpperCase(),country:typeof s[2]==='string'?s[2]:'Unknown',positionAt:new Date(s[3]*1000).toISOString(),lat:s[6],lon:s[5],altitudeFt:num(s[7])===null?null:Math.round(s[7]*3.28084),speedKnots:num(s[9])===null?null:Math.round(s[9]*1.94384),heading:num(s[10]),verticalRate:num(s[11]),onGround:s[8]===true,distanceKm:Math.round(distance*10)/10});
 }
 return {sourceAt:new Date(raw.time*1000).toISOString(),flights:flights.sort((a,b)=>a.distanceKm-b.distanceKm),excluded};
}
function utc(s){if(typeof s!=='string')return null;const normalized=/Z$|[+-]\d\d:\d\d$/.test(s)?s:s+'Z';return Number.isFinite(Date.parse(normalized))?new Date(normalized).toISOString():null;}
export function normalizeWeather(raw,airport,now=new Date()){
 if(!raw?.current||!raw.hourly||!Array.isArray(raw.hourly.time)||!utc(raw.current.time))throw new Error('Incomplete weather feed');
 if(!Number.isFinite(raw.latitude)||!Number.isFinite(raw.longitude)||distanceKm(raw.latitude,raw.longitude,airport.lat,airport.lon)>35)throw new Error('Wrong weather location');
 const c=raw.current,h=raw.hourly;
 const current={time:utc(c.time),temperature:num(c.temperature_2m),wind:num(c.wind_speed_10m),gust:num(c.wind_gusts_10m),direction:num(c.wind_direction_10m),precipitation:num(c.precipitation),cloud:num(c.cloud_cover),code:num(c.weather_code)};
 const hours=h.time.map((t,i)=>({time:utc(t),temperature:num(h.temperature_2m?.[i]),wind:num(h.wind_speed_10m?.[i]),gust:num(h.wind_gusts_10m?.[i]),precipitation:num(h.precipitation?.[i]),rainProbability:num(h.precipitation_probability?.[i]),visibility:num(h.visibility?.[i])})).filter(t=>t.time&&Date.parse(t.time)>=now.getTime()-3600000).slice(0,24);
 if(!hours.length)throw new Error('Forecast is out of date');
 return {airport:airport.icao,current,hours,condition:condition(current.code),classification:classify(current)};
}
export function summarize(flights,weather,thresholds){const airborne=flights.filter(f=>!f.onGround);const flag=classify(weather,thresholds);return {airborne:airborne.length,onGround:flights.length-airborne.length,flagged:flag.level==='unknown'?null:flag.level==='flagged'?airborne.length:0,classification:flag};}

// adsb.lol uses readsb fields: feet, knots, ft/min; its response `now` is milliseconds.
export function normalizeAdsb(raw,airport){
 if(!Number.isFinite(raw?.now)||raw.now<=0||!Array.isArray(raw.ac))throw new Error('Invalid alternate aircraft feed');
 const epoch=raw.now/1000;
 const states=raw.ac.map(a=>[a.hex,a.flight,'Unknown',Number.isFinite(a.seen_pos)&&a.seen_pos>=0?epoch-a.seen_pos:null,epoch,a.lon,a.lat,Number.isFinite(a.alt_baro)?a.alt_baro/3.28084:null,a.alt_baro==='ground',Number.isFinite(a.gs)?a.gs/1.94384:null,a.track,Number.isFinite(a.baro_rate)?a.baro_rate*.00508:null,null,null,null,false,0]);
 return {...normalizeFlights({time:epoch,states},airport),provider:'adsb.lol',license:'ODbL 1.0',licenseUrl:'https://opendatacommons.org/licenses/odbl/1-0/',attribution:'Aircraft data © adsb.lol contributors',fallback:true};
}
