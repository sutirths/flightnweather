import {getDashboard} from '../lib/flight-weather/service.mjs';
import {AIRPORTS} from '../lib/flight-weather/model.mjs';
export default async function handler(req,res){
 if(!['GET','HEAD'].includes(req.method)){res.setHeader('Allow','GET, HEAD');return res.status(405).json({error:'Method not allowed'});}
 const airport=new URL(req.url,'https://localhost').searchParams.get('airport')||'KDFW';
 if(!AIRPORTS.some(a=>a.icao===airport))return res.status(400).json({error:'Choose a supported airport.'});
 try{const data=await getDashboard(airport);res.setHeader('Cache-Control',data.issues.length?'no-store':'public, max-age=0, s-maxage=60');return res.status(200).json(data);}
 catch(e){console.error('Flight/weather feed unavailable:',e.message);res.setHeader('Cache-Control','no-store');return res.status(503).json({error:'Live providers are temporarily unavailable. Please retry shortly.'});}
}
