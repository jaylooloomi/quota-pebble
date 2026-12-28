// Fixed origins only. No device location, account or task data is sent.
type City={name:string,latitude:number,longitude:number};
const cache=new Map<string,{at:number,data:any}>();
async function request(origin:string,params:Record<string,string>){
  const response=await fetch(origin+'?'+new URLSearchParams(params),{signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!response.ok)throw Error('Weather unavailable');
  return await response.json() as any;
}
export async function weather(input:unknown){
  try{
    if(typeof input==='string'){
      const name=input.trim();
      if(!name||name.length>64)return null;
      const result=await request('https://geocoding-api.open-meteo.com/v1/search',{name,count:'5'});
      return (result.results??[]).map(({name,country,latitude,longitude}:City & {country:string})=>({name:name+', '+country,latitude,longitude}));
    }
    const {latitude,longitude}=input as City;
    if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null;
    const key=latitude+','+longitude,old=cache.get(key);
    if(old&&Date.now()-old.at<900000)return old;
    try{
      const data=await request('https://api.open-meteo.com/v1/forecast',{
        latitude:String(latitude),longitude:String(longitude),timezone:'auto',forecast_days:'5',
        current:'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,is_day',
        hourly:'temperature_2m,weather_code,is_day',daily:'weather_code,temperature_2m_max,temperature_2m_min'
      });
      if(!data.current?.time||!data.hourly?.time||!data.daily?.time)throw Error();
      if(cache.size>=24)cache.delete(cache.keys().next().value!);
      const entry={at:Date.now(),data};
      cache.set(key,entry);
      return entry;
    }catch{return old?{...old,stale:true}:null;}
  }catch{return null;}
}
