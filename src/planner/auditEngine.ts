import type { LayoutChecks, Project } from './types';
import {roomArea,footprint} from './geometryEngine';
export function auditRoom(project: Project, checks: LayoutChecks) {
  const {room}=project;
  const area=roomArea(room.points)/10000;
  const volume=area*room.h/100;
  const lumens=room.marks.filter(m=>m.type==='light').reduce((n,m)=>n+m.size,0);
  const vents=room.marks.filter(m=>m.type==='vent').length;
  const desks=project.items.filter(i=>i.kind==='desk');
  const windows=room.marks.filter(m=>m.type==='window');
  const isOffice=room.template==='office'||project.purchase==='tender';
  const occupants=Math.max(room.people,desks.length);
  const co2=occupants>0?Math.round((1000-420)*1e-6*volume/(occupants*.018)*60):null;
  const penalties={wall:18,door:18,collision:12,drawer:9,passage:7,socket:10,mark:3};
  const points=checks.issues.reduce((n,issue)=>n+(penalties[issue.kind]||0),0);
  const windowDistances=desks.map(item=>{
    const r=footprint(item),x=r.x+r.w/2,y=r.y+r.d/2;
    return Math.min(...windows.map(mark=>{
      const a=mark.angle*Math.PI/180;
      return Math.hypot(mark.x+Math.cos(a)*mark.size/2-x,mark.y+Math.sin(a)*mark.size/2-y);
    }));
  });
  return {area,volume,illuminance:area>0?Math.round(lumens/area):0,lightTarget:isOffice?300:150,vents,co2,
    safety:Math.max(0,100-points),isOffice,perDesk:desks.length?area/desks.length:null,
    minGap:checks.passages.length?Math.min(...checks.passages.map(p=>p.width)):null,
    nearestWindow:windows.length&&desks.length?Math.round(Math.min(...windowDistances)):null};
}
