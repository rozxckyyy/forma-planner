import type { Furniture, FurnitureKind, LayoutChecks, LayoutIssue, Mark, Passage, Point, Product, Project, Rect, Room } from './types';

type Placement = { item: Furniture; rect: Rect; poly: Point[]; clearance: Rect | null; score: number };
export type PurchaseReason = { kind: FurnitureKind; reason: string };

import {bounds,money,markNames,fromProduct,roomBounds} from './model';
const EPS=1e-6;
const cents=(price: number)=>Math.round(price*100);
const overlaps=(a: Rect,b: Rect)=>a.x<b.x+b.w-EPS&&a.x+a.w>b.x+EPS&&a.y<b.y+b.d-EPS&&a.y+a.d>b.y+EPS;
const corners=(r: Rect): Point[]=>[[r.x,r.y],[r.x+r.w,r.y],[r.x+r.w,r.y+r.d],[r.x,r.y+r.d]];
const cross=(a: Point,b: Point,c: Point)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const on=(p: Point,a: Point,b: Point)=>Math.abs(cross(a,b,p))<EPS&&p[0]>=Math.min(a[0],b[0])-EPS&&p[0]<=Math.max(a[0],b[0])+EPS&&p[1]>=Math.min(a[1],b[1])-EPS&&p[1]<=Math.max(a[1],b[1])+EPS;
const edges=(points: Point[])=>points.map((a,i): [Point, Point]=>[a,points[(i+1)%points.length]]);
function crosses(a: Point,b: Point,c: Point,d: Point) {
  return cross(a,b,c)*cross(a,b,d)<-EPS && cross(c,d,a)*cross(c,d,b)<-EPS;
}
function intersects(a: Point,b: Point,c: Point,d: Point) {
  return crosses(a,b,c,d)||on(a,c,d)||on(b,c,d)||on(c,a,b)||on(d,a,b);
}
export function roomArea(points: Point[]) {
  return Math.abs(edges(points).reduce((sum,[[x,y],[a,b]])=>sum+x*b-a*y,0))/2;
}
export function pointIn(p: Point,points: Point[]) {
  let inside=false;
  for (const [a,b] of edges(points)) {
    if(on(p,a,b))return true;
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;
  }
  return inside;
}
export function validContour(points: Point[]) {
  if(points.length<3||points.length>40||points.some(p=>p.some(n=>!Number.isFinite(n)||Math.abs(n)>4000))||roomArea(points)<10000)return false;
  const lines=edges(points);
  return lines.every(([a,b],i)=>{
    const [,next]=lines[(i+1)%lines.length];
    if(Math.hypot(a[0]-b[0],a[1]-b[1])<10||on(a,b,next)||on(next,a,b))return false;
    return lines.every(([c,d],j)=>i===j||(i+1)%lines.length===j||(j+1)%lines.length===i||!intersects(a,b,c,d));
  });
}
export function validRoomContour(room: Pick<Room,'points'|'template'>) {
  return room.template==='custom'&&room.points.length===0||validContour(room.points);
}
export function footprint(item: Pick<Furniture, 'angle' | 'w' | 'd' | 'x' | 'y'>): Rect {
  const turn=item.angle%180!==0;
  return {x:item.x,y:item.y,w:turn?item.d:item.w,d:turn?item.w:item.d};
}
export function itemPolygon(item: Furniture): Point[] {
  const r=footprint(item);
  if(item.shape!=='oval')return corners(r);
  return Array.from({length:28},(_,i): Point=>{
    const a=2*Math.PI*i/28;
    return [r.x+r.w*(1+Math.cos(a))/2,r.y+r.d*(1+Math.sin(a))/2];
  });
}
function convexOverlap(a: Point[],b: Point[]) {
  return [...edges(a),...edges(b)].every(([[x,y],[u,v]])=>{
    const dot=(p: Point)=>p[0]*(y-v)+p[1]*(u-x);
    const pa=a.map(dot),pb=b.map(dot);
    return Math.max(...pa)>Math.min(...pb)+EPS&&Math.max(...pb)>Math.min(...pa)+EPS;
  });
}
export function within(poly: Point[],room: Pick<Room, 'points'>) {
  const walls=edges(room.points);
  if (!poly.every(p=>pointIn(p,room.points))) return false;
  return edges(poly).every(([a,b])=>{
    if(walls.some(([c,d])=>crosses(a,b,c,d)))return false;
    const dx=b[0]-a[0],dy=b[1]-a[1];
    const stops=[0,1,...room.points.filter(p=>on(p,a,b)).map(([x,y])=>Math.abs(dx)>Math.abs(dy)?(x-a[0])/dx:(y-a[1])/dy)].sort((x,y)=>x-y);
    return stops.slice(1).every((t,i)=>pointIn([a[0]+dx*(t+stops[i])/2,a[1]+dy*(t+stops[i])/2],room.points));
  });
}
export function doorPolygon(mark: Mark): Point[] {
  const a=mark.angle*Math.PI/180;
  return [[mark.x,mark.y],...Array.from({length:19},(_,i): Point=>{
    const theta=a+mark.side*Math.PI*i/36;
    return [mark.x+Math.cos(theta)*mark.size,mark.y+Math.sin(theta)*mark.size];
  })];
}
function drawer(item: Furniture): Rect {
  const {x,y,w,d}=footprint(item), c=item.clearance;
  if(item.angle===90)return {x:x-c,y,w:c,d};
  if(item.angle===180)return {x,y:y-c,w,d:c};
  if(item.angle===270)return {x:x+w,y,w:c,d};
  return {x,y:y+d,w,d:c};
}
function pairGap(a: Rect,b: Rect): Omit<Passage, 'warning'> | null {
  const dx=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x),dy=Math.min(a.y+a.d,b.y+b.d)-Math.max(a.y,b.y);
  if(dx>=25&&dy<-EPS)return {width:-dy,x:Math.max(a.x,b.x),y:Math.min(a.y+a.d,b.y+b.d),w:dx,d:-dy};
  if(dy>=25&&dx<-EPS)return {width:-dx,x:Math.min(a.x+a.w,b.x+b.w),y:Math.max(a.y,b.y),w:-dx,d:dy};
  return null;
}
function circulationPair(a: Pick<Placement, 'item' | 'rect'>,b: Pick<Placement, 'item' | 'rect'>) {
  // A desk and its working chair use a separate working zone.
  if((a.item.kind==='desk'&&b.item.kind==='chair')||(b.item.kind==='desk'&&a.item.kind==='chair'))return null;
  return pairGap(a.rect,b.rect);
}
const isAgainstWall=(a: {rect: Rect},b: {rect: Rect})=>a.rect.x===b.rect.x || a.rect.y===b.rect.y;
export function checkLayout(project: Project): LayoutChecks {
  const {room,items,minPass}=project;
  const hasWalls=room.points.length>0;
  const issues: LayoutIssue[]=[],passages: Passage[]=[];
  const shapes=items.map(item=>({item,rect:footprint(item),poly:itemPolygon(item)}));
  const doors=room.marks.filter(m=>m.type==='door').map(mark=>({mark,poly:doorPolygon(mark)}));
  const mention=(kind: LayoutIssue['kind'],text: string,itemIds: string[]=[],markId?: string)=>issues.push({kind,text,itemIds,markId});
  for(const {mark} of doors)if(mark.size<minPass)
    mention('passage','Ширина дверного проёма '+mark.size+' см при минимуме '+minPass+' см.',[],mark.id);
  for(const [i,a] of shapes.entries()) {
    if(hasWalls&&!within(a.poly,room))mention('wall',a.item.name+' выходит за контур комнаты.',[a.item.id]);
    for(const {mark,poly} of doors)if(convexOverlap(a.poly,poly))mention('door',a.item.name+' перекрывает зону открывания двери.',[a.item.id],mark.id);
    if(a.item.clearance) {
      const area=drawer(a.item),poly=corners(area);
      const obstruction=shapes.find(b=>b!==a&&overlaps(area,b.rect)&&convexOverlap(poly,b.poly));
      if(obstruction || hasWalls&&!within(poly,room))mention('drawer','Зоне открывания «'+a.item.name+'» мешает '+(obstruction?obstruction.item.name:'стена')+'.',[a.item.id,...(obstruction?[obstruction.item.id]:[])]);
      else if(doors.some(door=>convexOverlap(poly,door.poly)))mention('drawer','Зона открывания «'+a.item.name+'» пересекается с зоной двери.',[a.item.id]);
    }
    for(const mark of room.marks.filter(m=>m.type==='socket'))if(pointIn([mark.x,mark.y],a.poly))mention('socket',a.item.name+' закрывает розетку.',[a.item.id],mark.id);
    for(const b of shapes.slice(i+1)) {
      if(overlaps(a.rect,b.rect)&&convexOverlap(a.poly,b.poly)) {
        mention('collision',a.item.name+' и '+b.item.name+' пересекаются.',[a.item.id,b.item.id]);
        continue;
      }
      const gap=circulationPair(a,b);
      if(!gap || gap.width>Math.max(minPass,120))continue;
      if(gap.width<20 && isAgainstWall(a,b))continue;
      if(shapes.some(c=>c!==a&&c!==b&&overlaps(c.rect,gap)))continue;
      passages.push({...gap,warning:gap.width<minPass});
      if(gap.width<minPass)mention('passage','Между «'+a.item.name+'» и «'+b.item.name+'» '+Math.round(gap.width)+' см при минимуме '+minPass+' см.',[a.item.id,b.item.id]);
    }
  }
  if(hasWalls)for(const mark of room.marks)if(!pointIn([mark.x,mark.y],room.points))mention('mark',markNames[mark.type]+' находится за контуром.',[],mark.id);
  return {issues,passages};
}

function wallsDistance(rect: Rect,b: ReturnType<typeof bounds>) {
  return Math.min(rect.x-b.minX,rect.y-b.minY,b.maxX-rect.x-rect.w,b.maxY-rect.y-rect.d);
}
function wallPoints(room: Room): Point[] {
  return room.marks.filter(mark=>mark.type==='window').map(mark=>{
    const a=mark.angle*Math.PI/180;
    return [mark.x+Math.cos(a)*mark.size/2,mark.y+Math.sin(a)*mark.size/2];
  });
}
export function fitFurnitureToTemplate(project: Project, room: Project['room']) {
  const previous = roomBounds(project.room), next = roomBounds(room);
  const x = next.minX - previous.minX, y = next.minY - previous.minY;
  const items = project.items.map(item => x || y ? {...item,x:item.x+x,y:item.y+y} : item);
  const fixed = items.filter(item => within(itemPolygon(item),room));
  if(fixed.length===items.length)return {items,blocked:[]};

  const fixedIds=new Set(fixed.map(item=>item.id));
  const result=autoArrange({...project,room},'fit',items.filter(item=>!fixedIds.has(item.id)),fixed);
  const fitted=new Map(result.items.map(item=>[item.id,item]));
  return {items:items.map(item=>fitted.get(item.id)??item),blocked:result.blocked};
}

export function autoArrange(project: Project,strategy: 'walls' | 'zones' | 'fit',target=project.items,fixed: Furniture[] = []) {
  const {room}=project;
  if(!room.points.length)return {items:target,blocked:target.map(item=>({item,reason:'Сначала нарисуйте контур стен.'})),placed:0,total:0};
  const b=bounds(room.points);
  const windows=wallPoints(room);
  const wish=project.wishes.toLowerCase();
  const nearWindow=/окн|свет/.test(wish);
  const rotated=target.slice().sort((a,b)=>Number(b.owned)-Number(a.owned)||b.w*b.d-a.w*a.d);
  const placed: Placement[]=fixed.map(item=>({
    item,rect:footprint(item),poly:itemPolygon(item),clearance:item.clearance?drawer(item):null,score:0,
  }));
  const blocked: {item: Furniture; reason: string}[]=[];
  const doors=room.marks.filter(m=>m.type==='door').map(doorPolygon);
  const sockets=room.marks.filter(m=>m.type==='socket');
  const step=Math.max(15,Math.ceil(Math.max(b.maxX-b.minX,b.maxY-b.minY)/35));
  let subtotal=0;
  for(const item of rotated) {
    const price=cents(item.price);
    if(strategy!=='fit'&&!item.owned&&project.mode==='purchase'&&(subtotal+price>cents(project.budget) || project.itemBudget>0&&price>cents(project.itemBudget))) {
      blocked.push({item,reason:item.name+' — '+money(item.price)+' превышает доступный лимит.'});
      continue;
    }
    let choice: Placement | null=null;
    for(const angle of [item.angle,(item.angle+90)%360,(item.angle+180)%360,(item.angle+270)%360]) {
      const {w,d}=footprint({...item,angle});
      const xs=[...new Set([b.minX+12,b.maxX-w-12,...Array.from({length:Math.max(0,Math.floor((b.maxX-w-b.minX)/step)+1)},(_,i)=>b.minX+i*step)])];
      const ys=[...new Set([b.minY+12,b.maxY-d-12,...Array.from({length:Math.max(0,Math.floor((b.maxY-d-b.minY)/step)+1)},(_,i)=>b.minY+i*step)])];
      if(strategy==='fit'&&w<=b.maxX-b.minX&&d<=b.maxY-b.minY){
        xs.push(b.maxX-w,Math.max(b.minX,Math.min(item.x,b.maxX-w)));
        ys.push(b.maxY-d,Math.max(b.minY,Math.min(item.y,b.maxY-d)));
      }
      for(const x of xs)for(const y of ys) {
        const candidate={...item,x,y,angle},rect={x,y,w,d};
        if(x<b.minX||x+w>b.maxX||y<b.minY||y+d>b.maxY)continue;
        const poly=itemPolygon(candidate);
        if(!within(poly,room)||doors.some(p=>convexOverlap(poly,p)))continue;
        if(sockets.some(mark=>pointIn([mark.x,mark.y],poly)))continue;
        const clearance=item.clearance?drawer(candidate):null;
        if(clearance) {
          const opening=corners(clearance);
          if(!within(opening,room)||doors.some(p=>convexOverlap(opening,p)))continue;
        }
        let shortPassage=false;
        const obstruction=placed.some(b=>{
          if(overlaps(rect,b.rect)&&convexOverlap(poly,b.poly))return true;
          if(clearance&&overlaps(clearance,b.rect) || b.clearance&&overlaps(rect,b.clearance))return true;
          const gap=circulationPair({item,rect},b);
          if(!gap||gap.width>=project.minPass||gap.width<20&&isAgainstWall({rect},b))return false;
          shortPassage=true;
          return strategy!=='fit';
        });
        if(obstruction)continue;
        const cx=x+w/2,cy=y+d/2;
        const goalX=b.minX+(b.maxX-b.minX)*(item.kind==='desk'||item.kind==='shelf'?.72:.3);
        const goalY=b.minY+(b.maxY-b.minY)*(item.kind==='desk'||item.kind==='shelf'?.28:.65);
        let score=strategy==='walls'?wallsDistance(rect,b)*2 + (y-b.minY)*.18 + (x-b.minX)*.12:
          Math.hypot(cx-goalX,cy-goalY)*.77+wallsDistance(rect,b)*.24;
        if(strategy==='fit')score=Math.hypot(x-item.x,y-item.y)+(angle===item.angle?0:15)+(shortPassage?project.minPass:0);
        else if(nearWindow&&item.kind==='desk'&&windows.length)score+=Math.min(...windows.map(([u,v])=>Math.hypot(cx-u,cy-v)))*1.5;
        if(angle!==item.angle)score+=1.2;
        if(!choice||score<choice.score)choice={item:candidate,rect,poly,clearance,score};
      }
    }
    if(choice) {
      placed.push(choice);
      if(!item.owned)subtotal+=price;
    } else blocked.push({item,reason:strategy==='fit'
      ? item.name+' — не найдено свободное место '+item.w+' × '+item.d+' см с доступом к проёмам.'
      : item.name+' — не найдено свободное место '+item.w+' × '+item.d+' см с проходом от '+project.minPass+' см и доступом к проёмам.'});
  }
  const lookup=new Map(placed.map(p=>[p.item.id,p.item]));
  return {items:target.map(item=>lookup.get(item.id)||item),blocked,placed:placed.length-fixed.length,total:subtotal/100};
}

export function matchingProducts(project: Project,item: Furniture,products: Product[],{cheaper=false}={}) {
  const otherCost=project.items.reduce((sum,entry)=>sum+(entry.owned||entry.id===item.id?0:Math.round(entry.price*100)),0);
  const available=Math.round(project.budget*100)-otherCost;
  const limit=project.itemBudget ? Math.round(project.itemBudget*100) : Infinity;
  const candidates=products.filter(product=>{
    const {w,d,h}=product.dimensions;
    const cost=Math.round(product.price*100);
    return product.id!==item.productId&&product.kind===item.kind&&product.purchaseType===project.purchase&&product.inStock&&
      (!project.material||product.material===project.material)&&w<=item.w&&d<=item.d&&h<=item.h&&cost<=limit&&
      (cheaper ? product.price<item.price&&w>=item.w*.8&&d>=item.d*.8 : cost<=available);
  });
  const blockingKinds=new Set(['wall','collision','door','drawer','passage','socket']);
  const issueKey=(issue: LayoutIssue)=>JSON.stringify([issue.kind,issue.itemIds,issue.markId]);
  const existingIssues=new Set(checkLayout(project).issues.map(issueKey));
  return candidates.filter(product=>{
    const replacement=fromProduct(product,{id:item.id,x:item.x,y:item.y,angle:item.angle});
    const items=project.items.map(entry=>entry.id===item.id?replacement:entry);
    return !checkLayout({...project,items}).issues.some(issue=>
      blockingKinds.has(issue.kind)&&!existingIssues.has(issueKey(issue)));
  }).sort((a,b)=>Number(Math.round(a.price*100)>available)-Number(Math.round(b.price*100)>available)||a.price-b.price);
}
export function cheaperAnalogue(project: Project,item: Furniture,products: Product[]) {
  return matchingProducts(project,item,products,{cheaper:true})[0];
}
export function suggestPurchases(project: Project,products: Product[],kinds: FurnitureKind[]) {
  let remaining=cents(project.budget)-project.items.reduce((sum,item)=>sum+(item.owned?0:cents(item.price)),0);
  const additions: Furniture[]=[],reasons: PurchaseReason[]=[];
  for(const kind of kinds) {
    const list=products.filter(p=>p.kind===kind&&p.purchaseType===project.purchase&&p.inStock&&(!project.material||p.material===project.material)).sort((a,b)=>a.price-b.price);
    let chosen=null;
    for(const product of list) {
      if(cents(product.price)>remaining||project.itemBudget&&cents(product.price)>cents(project.itemBudget))continue;
      const item=fromProduct(product);
      const test=autoArrange(project,'zones',[...project.items,...additions,item]);
      const newIds=new Set([...additions,item].map(entry=>entry.id));
      if(test.blocked.some(r=>newIds.has(r.item.id)))continue;
      chosen=item;
      break;
    }
    if(chosen){additions.push(chosen);remaining-=cents(chosen.price);}
    else reasons.push({kind,reason:!list.length?'Нет подходящих товаров выбранного материала и способа закупки.':cents(list[0].price)>remaining||project.itemBudget&&cents(list[0].price)>cents(project.itemBudget)?'Ближайшая цена '+money(list[0].price)+' превышает свободный бюджет или лимит на позицию.':'Подходящие по цене товары не помещаются с заданными проходами.'});
  }
  return {additions,reasons};
}

export function furniturePlacementProblem(project: Pick<Project, 'room' | 'items'>, item: Furniture): string {
  const polygon = itemPolygon(item);
  if (project.room.points.length && !within(polygon, project.room)) return 'Предмет выходит за контур комнаты.';
  const rect = footprint(item);
  const obstacle = project.items.find(other => other.id !== item.id &&
    overlaps(rect, footprint(other)) && convexOverlap(polygon, itemPolygon(other)));
  return obstacle ? 'Мешает «' + obstacle.name + '».' : '';
}
