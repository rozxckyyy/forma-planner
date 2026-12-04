import type { AccountDraft } from './accountTypes';
import { normalizeFurnitureAsset } from './furnitureAsset';
import type { DataSource, Furniture, Mark, MarkType, Point, Procurement, Product, Project, Room, RoomTemplate } from './types';

type Template = Pick<Room, 'name' | 'w' | 'd' | 'h' | 'people'> & {
  marks: [type: MarkType, x: number, y: number, size?: number, angle?: number][];
};

export const templates: Record<Exclude<RoomTemplate, 'custom'>, Template> = {
  living: {name:'Гостиная', w:520, d:420, h:270, people:2, marks:[['window',140,0,234,0],['door',0,328,90,-90],['socket',28,165],['socket',496,209],['light',260,195,1800],['vent',493,35]]},
  office: {name:'Офис', w:650, d:480, h:290, people:4, marks:[['window',115,0,170,0],['window',362,0,170,0],['door',0,385,90,-90],['socket',28,135],['socket',625,135],['light',190,230,4900],['light',460,230,4900],['vent',613,45]]},
  kitchen: {name:'Кухня', w:350, d:310, h:265, people:2, marks:[['window',105,0,145,0],['door',0,224,85,-90],['socket',313,33],['light',165,160,2200],['vent',310,55]]},
  bedroom: {name:'Спальня', w:430, d:355, h:265, people:2, marks:[['window',126,0,175,0],['door',0,264,90,-90],['socket',32,50],['socket',405,263],['light',205,160,1900],['vent',386,34]]}
};
export const markNames = {door:'Дверь',window:'Окно',socket:'Розетка',light:'Светильник',vent:'Вентиляция'};
export const kindNames = {sofa:'Диван',shelf:'Стеллаж',table:'Стол',chair:'Стул / кресло',cabinet:'Шкаф / тумба',desk:'Рабочий стол',bed:'Кровать',other:'Другое'};
export const sampleProposal='/data/sample-proposal.html';
export const purchaseNames = {new:'Новая покупка',used:'Б/У · объявления',tender:'Служебная закупка'};
export const sourceNames = {manual:'Ручной ввод',scan:'Фото / обводка',import:'Импорт'};
export const procurementFields = {purpose:'Назначение помещения',owner:'Ответственный',article:'Статья бюджета',reason:'Обоснование выбора поставщика',proposal:'Ссылка на КП'};
export const blankTender = (): Procurement => ({purpose:'',owner:'',article:'',reason:'',proposal:''});
export const id = () => globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
export const money = (value: number) => new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(value)+' ₽';
export const rectangle = (w: number,d: number): Point[] => [[0,0],[w,0],[w,d],[0,d]];
export const bounds = (points: Point[]) => ({
  minX:Math.min(...points.map(p=>p[0])),minY:Math.min(...points.map(p=>p[1])),
  maxX:Math.max(...points.map(p=>p[0])),maxY:Math.max(...points.map(p=>p[1]))
});
export const roomBounds = (room: Pick<Room,'points'|'w'|'d'>) => room.points.length
  ? bounds(room.points) : {minX:0,minY:0,maxX:room.w,maxY:room.d};
export function projectFromTemplate(key: RoomTemplate='living'): Project {
  const tpl = key==='custom'?undefined:templates[key];
  const room: Room = {name:tpl?.name || 'Своя комната', template:key, w:tpl?.w || 500, d:tpl?.d || 400, h:tpl?.h || 270, people:tpl?.people || 2, source:'manual', verified:false, points:[], marks:[]};
  if(tpl)room.points = rectangle(room.w,room.d);
  room.marks = (tpl?.marks || []).map(([type,x,y,size,angle])=>({id:id(),type,x,y,size:size || 20,angle:angle || 0,side:1,source:'manual',verified:false}));
  return {version:1,room,items:[],mode:'purchase',purchase:'new',budget:80000,itemBudget:0,material:'',minPass:70,wishes:'',tender:blankTender(),background:null,layers:{furniture:true,marks:true,passages:true,background:true}};
}
export function fromProduct(product: Product, overrides: Partial<Furniture>={}): Furniture {
  const {w,d,h}=product.dimensions;
  return {id:id(),kind:product.kind,name:product.name,w,d,h,x:40,y:40,angle:0,price:product.price,owned:false,productId:product.id,material:product.material,shape:product.shape,source:product.dataSource,verified:product.isVerified,clearance:product.kind==='cabinet'?55:0,...overrides};
}
export function makeDemo(key: 'living' | 'office', products: Product[]): Project {
  const office = key==='office';
  const p = projectFromTemplate(office?'office':'living');
  const get=(productId: string,x: number,y: number,extra?: Partial<Furniture>)=>{
    const product=products.find(product=>product.id===productId);
    if(!product)throw new Error('В каталоге отсутствует позиция '+productId);
    return fromProduct(product,{x,y,...extra});
  };
  if (office) {
    p.purchase='tender';p.budget=126000;p.minPass=80;
    p.tender={purpose:'Офис на 4 рабочих места',owner:'Иван Петров',article:'Оснащение рабочих мест',reason:'Столы и кресла соответствуют габаритам и общему лимиту сметы.',proposal:sampleProposal};
    p.items=[get('tender-9',115,32),get('tender-9',400,32),get('tender-10',145,136),get('tender-10',430,136),
      get('tender-9',115,384,{angle:180}),get('tender-9',400,384,{angle:180}),get('tender-10',145,268),get('tender-10',430,268),get('tender-11',596,160,{angle:90})];
  } else {
    p.items=[get('new-1',31,31,{name:'Диван',owned:true,productId:'',price:0,source:'manual',verified:true}),
      get('new-2',410,30),get('new-3',113,197),get('new-8',337,335,{name:'Тумба под ТВ',clearance:0,owned:true,productId:'',price:0,source:'manual',verified:true})];
  }
  return p;
}
export function estimate(project: Project, products: Product[]) {
  const lookup = new Map(products.map(product=>[product.id,product]));
  let total=0;
  let allocated=0;
  const cents=(value: number)=>Math.round(value*100);
  const rows=project.items.filter(item=>!item.owned).map(item=>{
    const cost=cents(item.price);
    total+=cost;
    const product=lookup.get(item.productId);
    const overItem=project.itemBudget>0 && cost>cents(project.itemBudget);
    const overTotal=allocated+cost>cents(project.budget);
    if (!overItem && !overTotal) allocated+=cost;
    return {item,product,overItem,overTotal,wrongMode:!!product&&product.purchaseType!==project.purchase};
  });
  return {rows,total:total/100,remaining:(cents(project.budget)-total)/100,allocated:allocated/100};
}
const DB = 'forma-project';
function openDB() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('projects');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
async function withStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db=await openDB();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('projects',mode);
      const req=action(tx.objectStore('projects'));
      tx.oncomplete=()=>resolve(req.result);
      tx.onerror=()=>reject(tx.error);
      tx.onabort=()=>reject(tx.error);
    });
  } finally {db.close();}
}
export const readProject=()=>withStore<unknown>('readonly',store=>store.get('active'));
export const saveProject=(project: Project)=>withStore('readwrite',store=>store.put(project,'active'));

export const readAccountDraft=(accountId: string)=>withStore<AccountDraft | undefined>('readonly',store=>store.get('account:'+accountId));
export const saveAccountDraft=(accountId: string,draft: AccountDraft)=>withStore('readwrite',store=>store.put(draft,'account:'+accountId));

const num=(n: unknown,min: number,max: number,fallback: number)=>typeof n==='number' && Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback;
const str=(s: unknown,max=250)=>typeof s==='string'?s.slice(0,max):'';
export const own=<T extends object>(dict: T,key: unknown): key is keyof T=>
  typeof key==='string' && Object.prototype.hasOwnProperty.call(dict,key);
const source=(s: unknown): DataSource=>own(sourceNames,s)?s:'manual';
const image=(s: unknown)=>typeof s==='string' && s.length<=8000000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s)?s:'';
const record=(value: unknown): value is Record<string, unknown>=>!!value && typeof value==='object' && !Array.isArray(value);
const array=(value: unknown): unknown[]=>Array.isArray(value)?value:[];
const isPoint=(value: unknown): value is Point=>Array.isArray(value)&&value.length===2&&value.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=4000);

export function normalizeProject(data: unknown): Project {
  if (!record(data) || data.version!==1 || !record(data.room) || !Array.isArray(data.items)) throw new Error('Файл не является проектом «Форма» версии 1.');
  const room=data.room;
  const p=projectFromTemplate(own(templates,room.template)?room.template:'custom');
  const w=num(room.w,100,2000,p.room.w),d=num(room.d,100,2000,p.room.d);
  const pts=array(room.points).slice(0,40).filter(isPoint);
  const emptyRoom=p.room.template==='custom'&&Array.isArray(room.points)&&room.points.length===0;
  p.room={...p.room,name:str(room.name)||p.room.name,w,d,h:num(room.h,180,800,270),people:num(room.people,0,200,2),source:source(room.source),verified:room.verified===true,points:emptyRoom?[]:pts.length>=3?pts:rectangle(w,d)};
  const ids=new Set<string>();
  const entityId=(value: unknown)=>{
    let next=typeof value==='string' && /^[a-zA-Z0-9-]{1,64}$/.test(value) && !ids.has(value)?value:id();
    while(ids.has(next))next=id();
    ids.add(next);
    return next;
  };
  p.room.marks=array(room.marks).slice(0,120).flatMap((mark): Mark[]=>{
    if(!record(mark)||!own(markNames,mark.type))return [];
    return [{id:entityId(mark.id),type:mark.type,x:num(mark.x,-4000,4000,0),y:num(mark.y,-4000,4000,0),size:num(mark.size,1,mark.type==='light'?50000:2000,20),angle:num(mark.angle,-360,360,0),side:mark.side===-1?-1:1,source:source(mark.source),verified:mark.verified===true}];
  });
  p.items=array(data.items).slice(0,100).filter(record).map(item=>({
    id:entityId(item.id),name:str(item.name)||'Предмет',kind:own(kindNames,item.kind)?item.kind:'other',w:num(item.w,5,2000,60),d:num(item.d,5,2000,60),h:num(item.h,5,800,60),
    x:num(item.x,-4000,4000,30),y:num(item.y,-4000,4000,30),angle:((Math.round(num(item.angle,-360,360,0)/90)*90)%360+360)%360,
    price:num(item.price,0,1e8,0),owned:item.owned!==false,productId:str(item.productId),material:str(item.material),shape:item.shape==='oval'?'oval':'rectangle',
    source:source(item.source),verified:item.verified===true,clearance:num(item.clearance,0,300,0),photo:image(item.photo),modelAsset:normalizeFurnitureAsset(item.modelAsset)
  }));
  p.mode=data.mode==='simple'?'simple':'purchase';
  p.purchase=own(purchaseNames,data.purchase)?data.purchase:'new';
  p.budget=num(data.budget,0,1e8,80000);p.itemBudget=num(data.itemBudget,0,1e8,0);p.material=str(data.material);p.minPass=num(data.minPass,60,150,70);p.wishes=str(data.wishes,2000);
  const tender=record(data.tender)?data.tender:{};
  for(const key of Object.keys(p.tender))if(own(p.tender,key))p.tender[key]=str(tender[key],2000);
  const layers=record(data.layers)?data.layers:{};
  for(const key of Object.keys(p.layers))if(own(p.layers,key))p.layers[key]=layers[key]!==false;
  if(record(data.background)){
    const bg=data.background,src=image(bg.src);
    if(src)p.background={src,x:num(bg.x,-4000,4000,0),y:num(bg.y,-4000,4000,0),w:num(bg.w,20,4000,w),d:num(bg.d,20,4000,d),opacity:num(bg.opacity,0.05,1,.45)};
  }
  return p;
}
