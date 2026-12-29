import type {Rect} from './window-position';

export type SavedDisplay=Rect&{id:string};
type Screen={id:number;label?:string;bounds:Rect};
const sides=['main','left','right','above','below'] as const;
export type DisplayChoice={id:string;name:string;side:typeof sides[number];number:number};

export function readDisplay(raw:any):SavedDisplay|undefined{
  if(typeof raw?.id!=='string'||!raw.id||raw.id.length>64)return;
  const {id,x,y,width,height}=raw;
  if([x,y,width,height].every(Number.isFinite))return {id,x,y,width,height};
}

export const saveDisplay=(screen:Screen):SavedDisplay=>{
  const {x,y,width,height}=screen.bounds;return {id:String(screen.id),x,y,width,height};
};

// Windows can assign a new id after a reconnect or driver update; the same place and size is the next best match.
export function resolveDisplay<T extends Screen>(saved:SavedDisplay|undefined,screens:T[]):T|undefined{
  if(!saved)return;
  return screens.find(s=>String(s.id)===saved.id)
    ??screens.find(s=>(['x','y','width','height'] as const).every(key=>s.bounds[key]===saved[key]));
}

// Identical monitors share a name, so describe each by its position around the main screen.
export function displayChoices(screens:Screen[],primaryId:number):DisplayChoice[]{
  const center=(r:Rect)=>[r.x+r.width/2,r.y+r.height/2] as const;
  const main=screens.find(s=>s.id===primaryId),[mx,my]=main?center(main.bounds):[0,0];
  const placed=screens.map(s=>{
    const [x,y]=center(s.bounds),dx=x-mx,dy=y-my;
    const side:DisplayChoice['side']=s===main?'main':Math.abs(dx)>=Math.abs(dy)?(dx<0?'left':'right'):dy<0?'above':'below';
    return {id:String(s.id),name:s.label??'',side,distance:Math.hypot(dx,dy)};
  }).sort((a,b)=>sides.indexOf(a.side)-sides.indexOf(b.side)||a.distance-b.distance);
  return placed.map(({distance,...choice})=>{
    const same=placed.filter(p=>p.side===choice.side);
    return {...choice,number:same.length>1?same.findIndex(p=>p.id===choice.id)+1:0};
  });
}
