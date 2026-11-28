import test from 'node:test';import assert from 'node:assert/strict';
import {AIRPORTS,distanceKm,normalizeFlights,normalizeAdsb,normalizeWeather,classify,summarize} from '../lib/flight-weather/model.mjs';
import {buildDashboard} from '../lib/flight-weather/service.mjs';
import handler from '../api/flight-weather.mjs';
const now=new Date('2026-11-27T12:00:00Z'),epoch=now.getTime()/1000,airport=AIRPORTS[0];
function state(id='abc123',overrides={}){return Object.assign([id,'TST123 ','United States',epoch-10,epoch-5,airport.lon,airport.lat,1000,false,100,90,2,null,1100,'',false,0],overrides);}
function weather(a=airport){return {latitude:a.lat,longitude:a.lon,current:{time:'2026-11-27T12:00',temperature_2m:20,precipitation:0,weather_code:0,cloud_cover:5,wind_speed_10m:20,wind_direction_10m:190,wind_gusts_10m:30},hourly:{time:Array.from({length:48},(_,i)=>new Date(now.getTime()+i*3600000).toISOString().slice(0,16)),temperature_2m:Array(48).fill(20),wind_speed_10m:Array(48).fill(20),wind_gusts_10m:Array(48).fill(30),precipitation:Array(48).fill(0),precipitation_probability:Array(48).fill(10),visibility:Array(48).fill(10000)}};}
test('distance is zero at airport and plausible between airports',()=>{assert.equal(distanceKm(airport.lat,airport.lon,airport.lat,airport.lon),0);const d=distanceKm(airport.lat,airport.lon,AIRPORTS[1].lat,AIRPORTS[1].lon);assert(d>2200&&d<2300);});
test('aircraft conversion uses proper units and trimmed callsigns',()=>{const f=normalizeFlights({time:epoch,states:[state()]},airport).flights[0];assert.equal(f.altitudeFt,3281);assert.equal(f.speedKnots,194);assert.equal(f.callsign,'TST123');assert.equal(f.distanceKm,0);});
test('stale, missing, duplicate and out-of-region positions are not counted',()=>{const d=normalizeFlights({time:epoch,states:[state(),state(),state('stale',{3:epoch-121}),state('missing',{5:null}),state('far',{6:41,5:-74})]},airport);assert.equal(d.flights.length,1);assert.equal(d.excluded,2);});
test('missing altitude and velocity remain unknown rather than zero',()=>{const f=normalizeFlights({time:epoch,states:[state('abc',{7:null,9:null})]},airport).flights[0];assert.equal(f.altitudeFt,null);assert.equal(f.speedKnots,null);});
test('empty valid snapshot differs from malformed feed',()=>{assert.deepEqual(normalizeFlights({time:epoch,states:null},airport).flights,[]);assert.throws(()=>normalizeFlights({states:[]},airport));assert.throws(()=>normalizeFlights({time:epoch,states:{}},airport));});
test('weather normalizes UTC, location and 24-hour horizon',()=>{const w=normalizeWeather(weather(),airport,now);assert.equal(w.current.time,'2026-11-27T12:00:00.000Z');assert.equal(w.hours.length,24);assert.equal(w.current.temperature,20);assert.throws(()=>normalizeWeather({...weather(),latitude:0,longitude:0},airport,now));assert.throws(()=>normalizeWeather(weather(),airport,new Date('2027-01-01')));});
test('thresholds are explicit, adjustable, and null weather stays unknown',()=>{const w=normalizeWeather(weather(),airport,now).current;assert.equal(classify(w).level,'clear');assert.equal(classify(w,{wind:15,rain:.1}).level,'flagged');assert.equal(classify({...w,code:95}).level,'flagged');assert.equal(classify(null).level,'unknown');assert.equal(classify({...w,wind:null}).level,'unknown');});
test('exposure counts airborne unique positions only and is null for unknown weather',()=>{const flights=normalizeFlights({time:epoch,states:[state(),state('ground',{8:true})]},airport).flights;assert.equal(summarize(flights,{wind:40,precipitation:0,code:0}).flagged,1);assert.equal(summarize(flights,{wind:10,precipitation:0,code:0}).flagged,0);assert.equal(summarize(flights,null).flagged,null);});
test('flight outage preserves weather and never fabricates an aircraft count',async()=>{const fetcher=async url=>url.includes('opensky')?{ok:false,status:429}:{ok:true,json:async()=>AIRPORTS.map(a=>weather(a))};const d=await buildDashboard('KDFW',{fetcher,now});assert(d.weather);assert.equal(d.airspace,null);assert.equal(d.summary,null);assert.match(d.issues[0].message,/quota/);});
test('weather outage preserves aircraft with unknown exposure',async()=>{const fetcher=async url=>url.includes('open-meteo')?{ok:false,status:503}:{ok:true,json:async()=>({time:epoch,states:[state()]})};const d=await buildDashboard('KDFW',{fetcher,now});assert.equal(d.weather,null);assert.equal(d.summary.airborne,1);assert.equal(d.summary.flagged,null);});
test('both failed feeds reject, unsupported airports reject before fetching',async()=>{await assert.rejects(buildDashboard('KDFW',{fetcher:async()=>({ok:false,status:503}),now}));await assert.rejects(buildDashboard('NOPE',{fetcher:()=>{throw new Error('Should not fetch');},now}),/Unsupported/);});
test('API rejects arbitrary regions and write methods',async()=>{const res={code:200,status(c){this.code=c;return this;},json(x){this.body=x;return this;},setHeader(){}};await handler({method:'GET',url:'/api/flight-weather?airport=https://example.com'},res);assert.equal(res.code,400);await handler({method:'POST',url:'/api/flight-weather'},res);assert.equal(res.code,405);});

test('alternate aircraft feed preserves native units and filters stale positions',()=>{
 const raw={now:epoch*1000,ac:[{hex:'abc123',flight:'ALT123 ',lat:airport.lat,lon:airport.lon,seen_pos:5,alt_baro:5100,gs:119.1,track:60,baro_rate:1000},{hex:'bad',lat:airport.lat,lon:airport.lon,seen_pos:121},{hex:'missing',lat:airport.lat,lon:airport.lon}]};
 const d=normalizeAdsb(raw,airport);assert.equal(d.flights.length,1);assert.equal(d.flights[0].altitudeFt,5100);assert.equal(d.flights[0].speedKnots,119);assert.equal(d.provider,'adsb.lol');assert.equal(d.license,'ODbL 1.0');assert.equal(d.excluded,2);
});
test('live alternate feed is used and attributed when OpenSky fails',async()=>{
 const fetcher=async url=>url.includes('opensky')?{ok:false,status:503}:url.includes('adsb.lol')?{ok:true,json:async()=>({now:epoch*1000,ac:[{hex:'abc123',lat:airport.lat,lon:airport.lon,seen_pos:2,alt_baro:5000}]})}:{ok:true,json:async()=>AIRPORTS.map(a=>weather(a))};
 const d=await buildDashboard('KDFW',{fetcher,now});assert.equal(d.airspace.provider,'adsb.lol');assert.equal(d.airspace.flights.length,1);assert.equal(d.issues.length,0);assert.match(d.sources[0].detail,/ODbL/);
});

test('missing or nonfinite weather never produces a clear flag',()=>{
 for(const weather of [{},{wind:undefined,precipitation:0},{wind:NaN,precipitation:0},{wind:10,precipitation:Infinity}])assert.equal(classify(weather).level,'unknown');
});
test('stale primary provider snapshot triggers a fresh alternate feed',async()=>{
 const fetcher=async url=>url.includes('opensky')?{ok:true,json:async()=>({time:epoch-3600,states:[]})}:url.includes('adsb.lol')?{ok:true,json:async()=>({now:epoch*1000,ac:[]})}:{ok:true,json:async()=>AIRPORTS.map(a=>weather(a))};
 const d=await buildDashboard('KDFW',{fetcher,now});assert.equal(d.airspace.provider,'adsb.lol');assert.equal(d.issues.length,0);
});
