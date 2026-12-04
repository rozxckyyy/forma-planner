import type { Background, Furniture, Layer, LayoutChecks, Mark, Point, Project, Room, Selection } from './types';

type Context = CanvasRenderingContext2D;
type Screen = (x: number, y: number) => Point;
export type PlanTransform = ReturnType<typeof fit>;
type PlanOptions = {
  checks: LayoutChecks;
  width?: number;
  height?: number;
  density?: number;
  zoom?: number;
  selected?: Selection | null;
  drawing?: {points: Point[]; closed: boolean; active: number; preview: Point | null} | null;
  refresh?: () => void;
};

import {roomBounds} from './model';
import {doorPolygon,footprint,itemPolygon,pointIn} from './geometryEngine';

const imageCache=new Map<string, HTMLImageElement>();
const line=(ctx: Context,pts: Point[])=>{ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));};
const shape=(ctx: Context,pts: Point[],fill?: string | null,stroke?: string,width=1)=>{line(ctx,pts);ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}};
function round(ctx: Context,x: number,y: number,w: number,h: number,r: number,fill?: string | null,stroke?: string,width=1) {
  const corner=Math.min(r,w/2,h/2);
  ctx.beginPath();ctx.moveTo(x+corner,y);ctx.arcTo(x+w,y,x+w,y+h,corner);ctx.arcTo(x+w,y+h,x,y+h,corner);ctx.arcTo(x,y+h,x,y,corner);ctx.arcTo(x,y,x+w,y,corner);ctx.closePath();
  if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
}
function text(ctx: Context,value: string,x: number,y: number,opts: {align?: CanvasTextAlign; color?: string; bold?: boolean; size?: number; max?: number}={}) {
  ctx.textAlign=opts.align||'center';ctx.textBaseline='middle';ctx.fillStyle=opts.color||'#314437';
  ctx.font=(opts.bold?'650 ':'')+(opts.size||11)+'px Inter, Arial, sans-serif';
  ctx.fillText(value,x,y,opts.max||1000);
}
function tick(ctx: Context,x: number,y: number,vertical: boolean) {
  line(ctx,vertical?[[x-4,y],[x+4,y]]:[[x,y-4],[x,y+4]]);
  ctx.stroke();
}
function dim(ctx: Context,a: Point,b: Point,value: string,vertical=false) {
  ctx.strokeStyle='#91a097';ctx.lineWidth=.85;line(ctx,[a,b]);ctx.stroke();
  tick(ctx,...a,vertical);tick(ctx,...b,vertical);
  const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
  const w=value.length*6+13;
  ctx.save();ctx.translate(x,y);
  if(vertical)ctx.rotate(-Math.PI/2);
  round(ctx,-w/2,-8,w,16,5,'#f3f5ef');
  text(ctx,value,0,0,{color:'#566b5d',size:10});
  ctx.restore();
}
const units=(n: number)=>(Math.round(n)/100).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' м';
const horizontalPadding=(width: number)=>width<460?105:145;
const verticalPadding=116;
const fit=(room: Pick<Room,'points'|'w'|'d'>,width: number,height: number,zoom: number,background?: Background | null)=>{
  const b=roomBounds(room);
  const left=background?Math.min(b.minX,background.x):b.minX;
  const top=background?Math.min(b.minY,background.y):b.minY;
  const right=background?Math.max(b.maxX,background.x+background.w):b.maxX;
  const bottom=background?Math.max(b.maxY,background.y+background.d):b.maxY;
  const w=Math.max(right-left,1),d=Math.max(bottom-top,1);
  const s=Math.min(Math.max(1,width-horizontalPadding(width))/w,Math.max(1,height-verticalPadding)/d,1.7)*zoom;
  const x=width/2+10-(left+w/2)*s,y=height/2+3-(top+d/2)*s;
  return {x,y,s,b,xy:(a: number,b: number): Point=>[x+a*s,y+b*s],room:(a: number,b: number): Point=>[(a-x)/s,(b-y)/s]};
};
export function fitBackgroundToWorkspace(room: Room,width: number,height: number,imageWidth: number,imageHeight: number) {
  const tr=fit(room,width,height,1);
  const maxWidth=Math.min(4000,Math.max(1,width-horizontalPadding(width))/tr.s);
  const maxHeight=Math.min(4000,Math.max(1,height-verticalPadding)/tr.s);
  const scale=Math.min(maxWidth/imageWidth,maxHeight/imageHeight);
  const w=Math.max(20,imageWidth*scale),d=Math.max(20,imageHeight*scale);
  const {minX,minY,maxX,maxY}=tr.b;
  const clamp=(n: number)=>Math.max(-4000,Math.min(4000,n));
  return {x:clamp((minX+maxX-w)/2),y:clamp((minY+maxY-d)/2),w,d};
}
function drawFloor(ctx: Context,poly: Point[],screen: Screen,transform: PlanTransform) {
  ctx.save();
  ctx.shadowColor='#57694c30';ctx.shadowBlur=23;ctx.shadowOffsetY=10;
  shape(ctx,poly,'#f9f0e2');
  ctx.restore();
  ctx.save();
  line(ctx,poly);ctx.closePath();ctx.clip();
  const {minX,minY,maxX,maxY}=transform.b;
  for(let row=0,y=minY;y<maxY;row++,y+=33) {
    for(let i=0,x=minX-155+(row%3)*49;x<maxX;i++,x+=155) {
      const [a,b]=screen(x,y);
      const palette=['#f7eddf','#f2e7d6','#f8efdf','#f5e9d8','#f8ecdc'];
      ctx.fillStyle=palette[(row*7+i*3)%palette.length];
      ctx.fillRect(a,b,155*transform.s,33*transform.s);
      ctx.strokeStyle='#e7d8c47c';ctx.lineWidth=.7;ctx.strokeRect(a,b,155*transform.s,33*transform.s);
    }
  }
  ctx.restore();
}
function drawBackground(ctx: Context,bg: Background,tr: PlanTransform,refresh?: () => void) {
  let img=imageCache.get(bg.src);
  if(!img){img=new Image();imageCache.clear();imageCache.set(bg.src,img);img.src=bg.src;}
  if(!img.complete){if(refresh)img.onload=refresh;return;}
  if(!img.naturalWidth)return;
  const [x,y]=tr.xy(bg.x,bg.y);
  ctx.save();
  ctx.globalAlpha=bg.opacity;
  ctx.drawImage(img,x,y,bg.w*tr.s,bg.d*tr.s);
  ctx.restore();
}
function drawMark(ctx: Context,mark: Mark,tr: PlanTransform,selected: boolean) {
  const [x,y]=tr.xy(mark.x,mark.y),a=mark.angle*Math.PI/180;
  const size=mark.size*tr.s;
  if(mark.type==='window') {
    ctx.save();ctx.translate(x,y);ctx.rotate(a);
    round(ctx,0,-5,size,10,2,'#d9eceb',selected?'#286b50':'#709998',1.2);
    line(ctx,[[0,0],[size,0]]);ctx.strokeStyle='#7fa9a9';ctx.lineWidth=.8;ctx.stroke();
    ctx.restore();return;
  }
  if(mark.type==='door') {
    const poly=doorPolygon(mark).map(([u,v])=>tr.xy(u,v));
    const closed=a+mark.side*Math.PI/2;
    const edge: Point=[x+size*Math.cos(closed),y+size*Math.sin(closed)];
    line(ctx,[[x,y],edge]);ctx.lineWidth=8;ctx.strokeStyle='#f8eedf';ctx.stroke();
    shape(ctx,poly,'#f9edce69');
    ctx.save();ctx.setLineDash([4,3]);ctx.strokeStyle=selected?'#2a7255':'#a78e68';ctx.lineWidth=1.1;
    line(ctx,poly.slice(1));ctx.stroke();ctx.restore();
    line(ctx,[[x,y],poly[1]]);ctx.lineWidth=3;ctx.strokeStyle='#9f805d';ctx.stroke();
    return;
  }
  const fill={socket:'#fff9e9',light:'#fff2c5',vent:'#daece8'}[mark.type];
  round(ctx,x-7,y-7,14,14,4,fill,selected?'#20533d':'#779283',selected?2:1);
  if(mark.type==='socket'){line(ctx,[[x-2,y-2],[x-2,y+2]]);ctx.stroke();line(ctx,[[x+2,y-2],[x+2,y+2]]);ctx.stroke();}
  if(mark.type==='light'){ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.stroke();}
  if(mark.type==='vent'){for(let i=-3;i<=3;i+=3){line(ctx,[[x-3,y+i],[x+3,y+i]]);ctx.stroke();}}
}
function furnitureTop(ctx: Context,item: Furniture,tr: PlanTransform,selected: boolean,flagged: boolean,showLabel=true) {
  const r=footprint(item),[x,y]=tr.xy(r.x,r.y);
  const s=tr.s,w=item.w*s,d=item.d*s;
  const fill=item.owned?'#b8c5a6':'#dfc4a0',edge=item.owned?'#748d70':'#b29673',light=item.owned?'#ccd8ba':'#ead5b6';
  ctx.save();ctx.translate(x+r.w*s/2,y+r.d*s/2);ctx.rotate(item.angle*Math.PI/180);
  ctx.shadowColor='#5c4d3429';ctx.shadowOffsetY=2;ctx.shadowBlur=5;
  if(item.shape==='oval') {
    ctx.beginPath();ctx.ellipse(0,0,w/2,d/2,0,0,2*Math.PI);ctx.fillStyle=light;ctx.fill();ctx.shadowColor='transparent';
    ctx.lineWidth=selected?2:1.2;ctx.strokeStyle=flagged?'#bb644e':selected?'#326d4e':edge;ctx.stroke();
    if(w>25&&d>15){ctx.beginPath();ctx.ellipse(0,0,w*.45,d*.38,0,0,2*Math.PI);ctx.strokeStyle='#c7a982';ctx.lineWidth=.7;ctx.stroke();}
  } else {
    round(ctx,-w/2,-d/2,w,d,Math.min(7,d*.12),fill,flagged?'#bb644e':selected?'#326d4e':edge,selected?2:1.1);
    ctx.shadowColor='transparent';
    const inset=Math.min(5,w*.08,d*.1);
    if(item.kind==='sofa') {
      round(ctx,-w/2+inset,-d/2+inset,w-inset*2,d*.23,4,'#a4b694',edge,.7);
      const arm=w*.085,back=d*.27,cush=(w-2*arm-inset*3)/3;
      for(let i=0;i<3;i++)round(ctx,-w/2+arm+inset+i*(cush+inset*.5),-d/2+back,cush,d-back-inset,4,light,edge,.7);
      round(ctx,-w/2+inset,-d/2+back,arm-inset,d-back-inset,3,light,edge,.7);
      round(ctx,w/2-arm,-d/2+back,arm-inset,d-back-inset,3,light,edge,.7);
    } else if(item.kind==='bed') {
      round(ctx,-w/2+inset,-d/2+inset,w-2*inset,d*.23,4,'#f4ecda',edge,.7);
      round(ctx,-w/2+inset,-d/2+d*.27,w-2*inset,d*.73-inset,4,light,edge,.7);
    } else if(item.kind==='shelf'||item.kind==='cabinet') {
      round(ctx,-w/2+inset,-d/2+inset,w-2*inset,d-2*inset,2,light,edge,.7);
      for(const q of [-1/6,1/6]){line(ctx,[[w*q,-d/2+inset],[w*q,d/2-inset]]);ctx.stroke();}
    } else {
      round(ctx,-w/2+inset,-d/2+inset,w-2*inset,d-2*inset,3,light,edge,.7);
    }
  }
  ctx.restore();
  if(showLabel&&Math.min(r.w,r.d)*s>16) {
    const name=item.name.split(' · ')[0];
    const max=r.w*s+2;
    ctx.save();ctx.shadowColor='#fffc';ctx.shadowBlur=4;
    text(ctx,name,x+r.w*s/2,y+r.d*s/2,{size:max<55?8.5:Math.min(11.5,max/7),max,bold:true,color:'#35483a'});
    ctx.restore();
  }
}
function drawGrid(ctx: Context,width: number,height: number) {
  ctx.fillStyle='#f3f5ef';ctx.fillRect(0,0,width,height);
  for(let y=8;y<height;y+=16)for(let x=8;x<width;x+=16){ctx.fillStyle='#cad6c9';ctx.fillRect(x,y,1,1);}
}
function draw2D(ctx: Context,width: number,height: number,project: Project,opts: PlanOptions) {
  const {selected,checks,zoom=1,drawing,refresh}=opts;
  const tr=fit(project.room,width,height,zoom,project.background);
  const poly=project.room.points.map(([x,y])=>tr.xy(x,y));
  ctx.save();
  if(drawing)ctx.globalAlpha=.52;
  if(poly.length)drawFloor(ctx,poly,tr.xy,tr);
  if(project.layers.background&&project.background)drawBackground(ctx,project.background,tr,refresh);
  if(project.layers.passages) {
    for(const gap of checks.passages) {
      const [x,y]=tr.xy(gap.x,gap.y),w=gap.w*tr.s,h=gap.d*tr.s;
      ctx.save();ctx.setLineDash([4,4]);
      round(ctx,x,y,w,h,4,gap.warning?'#e7a58d45':'#b4cbae64',gap.warning?'#b6654d':'#799a75',.9);
      ctx.restore();
      if(w>20&&h>16)text(ctx,Math.round(gap.width)+' см',x+w/2,y+h/2,{size:9,color:gap.warning?'#903f2e':'#54785a',max:w-3});
    }
  }
  const {b,xy}=tr;
  const [l,t]=xy(b.minX,b.minY),[r,bottom]=xy(b.maxX,b.maxY);
  if(poly.length){
    shape(ctx,poly,null,'#3b5444',6.5);
    shape(ctx,poly,null,'#78917e',1);
  }
  if(project.layers.marks)for(const mark of project.room.marks)drawMark(ctx,mark,tr,selected?.id===mark.id);
  if(project.layers.furniture) {
    const bad=new Set(checks.issues.filter(issue=>!['socket'].includes(issue.kind)).flatMap(issue=>issue.itemIds));
    for(const item of project.items)furnitureTop(ctx,item,tr,selected?.id===item.id,bad.has(item.id));
  }
  if(poly.length){
    dim(ctx,[l,t-24],[r,t-24],units(b.maxX-b.minX));
    dim(ctx,[l-22,t],[l-22,bottom],units(b.maxY-b.minY),true);
  }
  ctx.restore();
  if(drawing) {
    const {points,closed,active,preview}=drawing;
    const nodes=points.map(([x,y])=>xy(x,y));
    ctx.save();
    if(closed)shape(ctx,nodes,'#b1ceac46','#285e45',3);
    else if(nodes.length){
      line(ctx,nodes);ctx.strokeStyle='#285e45';ctx.lineWidth=3;ctx.stroke();
      if(preview){
        const end=xy(...preview);
        line(ctx,[nodes[nodes.length-1],end]);ctx.setLineDash([6,4]);ctx.stroke();ctx.setLineDash([]);
      }
    }
    ctx.restore();
    nodes.forEach(([x,y],i)=>{
      const highlighted=i===active||!closed&&i===0;
      const r=highlighted?6:4;
      round(ctx,x-r,y-r,2*r,2*r,r,highlighted?'#33704a':'#fff',highlighted?'#fff':'#33704a',2);
    });
  }
  return tr;
}

export function renderPlan(canvas: HTMLCanvasElement,project: Project,opts: PlanOptions) {
  const ctx=canvas.getContext('2d');
  const width=opts.width||canvas.clientWidth,height=opts.height||canvas.clientHeight;
  const density=opts.density||Math.min(devicePixelRatio||1,2);
  if(!ctx||!width||!height)return null;
  if(canvas.width!==Math.round(width*density)||canvas.height!==Math.round(height*density)){canvas.width=Math.round(width*density);canvas.height=Math.round(height*density);}
  ctx.setTransform(density,0,0,density,0,0);
  drawGrid(ctx,width,height);
  return draw2D(ctx,width,height,project,opts);
}
export function hitPlan(x: number,y: number,project: Project,layers: Record<Layer,boolean>): Selection | null {
  if(layers.marks)for(const mark of [...project.room.marks].reverse()) {
    if(mark.type==='door'||mark.type==='window'){
      const a=(mark.angle+(mark.type==='door'?mark.side*90:0))*Math.PI/180;
      const dx=Math.cos(a),dy=Math.sin(a);
      const t=Math.max(0,Math.min(mark.size,(x-mark.x)*dx+(y-mark.y)*dy));
      if(Math.hypot(x-mark.x-dx*t,y-mark.y-dy*t)<14)return {type:'mark',id:mark.id};
    }
    if(Math.hypot(x-mark.x,y-mark.y)<15)return {type:'mark',id:mark.id};
  }
  if(layers.furniture)for(const item of [...project.items].reverse())if(pointIn([x,y],itemPolygon(item)))return {type:'item',id:item.id};
  return null;
}
