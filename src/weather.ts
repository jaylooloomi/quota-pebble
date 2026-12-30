// Fixed origins only. No device location, account or task data is sent.
type City={name:string,latitude:number,longitude:number};
type Place=City&{id:number,country?:string};
const places='https://geocoding-api.open-meteo.com/v1/';
const languages=['zh-TW','en','ja','ko'];
const cache=new Map<string,{at:number,data:any}>();
async function request(origin:string,params:Record<string,string>){
  const response=await fetch(origin+'?'+new URLSearchParams(params),{signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!response.ok)throw Error('Weather unavailable');
  return await response.json() as any;
}
export async function weather(input:unknown){
  try{
    // `search` finds places. `id` names one known place in another language; places saved by
    // older versions have no id and are recognized by their coordinates.
    if(input&&typeof input==='object'&&'language' in input){
      const {search,id,language,near}=input as {search?:unknown,id?:unknown,language:unknown,near?:City};
      if(!languages.includes(language as string))return null;
      const known=Number.isSafeInteger(id)&&(id as number)>0,name=typeof search==='string'?search.trim():'';
      if(!known&&(!name||name.length>64))return null;
      const found:Place[]=known?[await request(places+'get',{id:String(id),language:language as string})]
        :(await request(places+'search',{name,count:near?'20':'5',language:language as string})).results??[];
      return found.filter(p=>p?.name&&(!near||Math.abs(p.latitude-near.latitude)<.01&&Math.abs(p.longitude-near.longitude)<.01))
        .map(({id,name,country,latitude,longitude})=>({id,name:country?name+', '+country:name,latitude,longitude}));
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
