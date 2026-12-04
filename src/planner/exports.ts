import type { LayoutChecks, Project } from './types';
import type { auditRoom } from './auditEngine';
import type { estimate as estimateProject } from './model';

type Estimate = ReturnType<typeof estimateProject>;

import {money,purchaseNames,procurementFields,sourceNames} from './model';
import {renderPlan} from './plan';

const encoder=new TextEncoder();
const proposalLink=(value: string)=>new URL(value,location.href).href;
const sheetRows=(project: Project,estimate: Estimate,checks: LayoutChecks)=>[
  ['Проект',project.room.name],['Способ закупки',purchaseNames[project.purchase]],['Бюджет, ₽',project.budget],['Лимит на позицию, ₽',project.itemBudget||'Без лимита'],
  ...(project.purchase==='tender'?(Object.keys(procurementFields) as (keyof Project['tender'])[]).map(key=>[procurementFields[key],project.tender[key]]):[]),
  [],
  ['Позиция','Ширина, см','Глубина, см','Высота, см','Цена, ₽','Материал','Магазин / поставщик','Ссылка','Наличие','КП','Источник','Проверка','Бюджет'],
  ...estimate.rows.map(({item,product,overItem,overTotal})=>[item.name,item.w,item.d,item.h,item.price,item.material,product?.storeName||'',product?.storeUrl||'',product?(product.inStock?'Демо: в наличии':'Демо: нет в наличии'):'',product?.commercialProposalUrl?proposalLink(product.commercialProposalUrl):'',sourceNames[item.source],item.verified?'Проверено':'Требует проверки',overItem||overTotal?'За лимитом':'В пределах лимита']),
  [],['Итого, ₽',estimate.total],['Остаток бюджета, ₽',estimate.remaining],['Уложилось в лимиты, ₽',estimate.allocated],
  [],['Результаты проверок'],...checks.issues.map(issue=>[issue.text]),...(checks.issues.length?[]:[['Замечания по плану отсутствуют']])
];
function download(bytes: BlobPart,type: string,name: string) {
  const blob=new Blob([bytes],{type}),url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
export function exportProject(project: Project) {
  download(JSON.stringify(project,null,2),'application/json','forma-project.json');
}
export function exportCSV(project: Project,estimate: Estimate,checks: LayoutChecks) {
  const csv=sheetRows(project,estimate,checks).map(row=>row.map(value=>{
    if(typeof value==='number')return String(value).replace('.',',');
    const text=String(value??'');
    const safe=/^[\s\uFEFF]*[=+\-@]/.test(text)?("'"+text):text;
    return '"'+safe.replaceAll('"','""')+'"';
  }).join(';')).join('\r\n');
  download('\uFEFF'+csv,'text/csv;charset=utf-8','forma-estimate.csv');
}
const escapeXML=(s: unknown)=>String(s??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function crc32(bytes: Uint8Array) {
  let crc=-1;
  for(const byte of bytes){
    crc^=byte;
    for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return (crc^-1)>>>0;
}
function zipStore(files: Record<string,string>) {
  const local=[],central=[];
  let offset=0,centralSize=0;
  for(const [path,value] of Object.entries(files)) {
    const name=encoder.encode(path),bytes=encoder.encode(value),crc=crc32(bytes);
    const header=new Uint8Array(30+name.length),h=new DataView(header.buffer);
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(12,33,true);h.setUint32(14,crc,true);h.setUint32(18,bytes.length,true);h.setUint32(22,bytes.length,true);h.setUint16(26,name.length,true);header.set(name,30);
    const index=new Uint8Array(46+name.length),v=new DataView(index.buffer);
    v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(14,33,true);v.setUint32(16,crc,true);v.setUint32(20,bytes.length,true);v.setUint32(24,bytes.length,true);v.setUint16(28,name.length,true);v.setUint32(42,offset,true);index.set(name,46);
    local.push(header,bytes);central.push(index);offset+=header.length+bytes.length;centralSize+=index.length;
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true);e.setUint16(8,central.length,true);e.setUint16(10,central.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
  return new Blob([...local,...central,end]);
}
export function exportXLSX(project: Project,estimate: Estimate,checks: LayoutChecks) {
  const rows=sheetRows(project,estimate,checks).map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{
    const ref=String.fromCharCode(65+j)+(i+1);
    return typeof v==='number'?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+escapeXML(v)+'</t></is></c>';
  }).join('')+'</row>').join('');
  const rels='http://schemas.openxmlformats.org/package/2006/relationships';
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const od='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const types='http://schemas.openxmlformats.org/package/2006/content-types';
  const zip=zipStore({
    '[Content_Types].xml':'<Types xmlns="'+types+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="'+rels+'"><Relationship Id="rId1" Type="'+od+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+od+'"><sheets><sheet name="Смета" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+rels+'"><Relationship Id="rId1" Type="'+od+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><cols><col min="1" max="1" width="56" customWidth="1"/><col min="2" max="7" width="20" customWidth="1"/><col min="8" max="13" width="28" customWidth="1"/></cols><sheetData>'+rows+'</sheetData></worksheet>'
  });
  download(zip,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','forma-estimate.xlsx');
}
function pdfFromCanvases(canvases: HTMLCanvasElement[]) {
  const data: BlobPart[]=[],offsets=[0];
  let length=0;
  const append=(value: string | (Uint8Array & BlobPart))=>{const bytes=typeof value==='string'?encoder.encode(value):value;data.push(bytes);length+=bytes.length;};
  const object=(id: number,text: string)=>{offsets[id]=length;append(id+' 0 obj\n');append(text);append('\nendobj\n');};
  append('%PDF-1.4\n%FORMA\n');
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,'<< /Type /Pages /Count '+canvases.length+' /Kids ['+canvases.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  for(const [i,canvas] of canvases.entries()) {
    const index=3+i*3;
    object(index,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im '+(index+2)+' 0 R >> >> /Contents '+(index+1)+' 0 R >>');
    const command='q 595 0 0 842 0 0 cm /Im Do Q\n';
    object(index+1,'<< /Length '+command.length+' >>\nstream\n'+command+'endstream');
    const img=Uint8Array.from(atob(canvas.toDataURL('image/jpeg',.91).split(',')[1]),c=>c.charCodeAt(0));
    offsets[index+2]=length;
    append((index+2)+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+canvas.width+' /Height '+canvas.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+img.length+' >>\nstream\n');
    append(img);append('\nendstream\nendobj\n');
  }
  const start=length;
  append('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for(const offset of offsets.slice(1))append(String(offset).padStart(10,'0')+' 00000 n \n');
  append('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF');
  return new Blob(data);
}
export function exportPDF(project: Project,estimate: Estimate,checks: LayoutChecks,audit: ReturnType<typeof auditRoom>) {
  const pages: HTMLCanvasElement[]=[];
  let ctx: CanvasRenderingContext2D,y=0;
  function page() {
    const c=document.createElement('canvas');c.width=1190;c.height=1684;pages.push(c);
    const context=c.getContext('2d');
    if(!context)throw new Error('Не удалось подготовить лист PDF.');
    ctx=context;ctx.scale(2,2);
    ctx.fillStyle='#fff';ctx.fillRect(0,0,595,842);
    ctx.fillStyle='#224d3a';ctx.font='bold 22px Arial';ctx.fillText('Форма.  '+project.room.name,34,40,520);
    ctx.font='11px Arial';ctx.fillText('Планировка и смета  ·  '+new Date().toLocaleDateString('ru-RU'),34,59);
    ctx.fillStyle='#e3ece2';ctx.fillRect(34,68,527,1);
    ctx.fillStyle='#52665a';ctx.font='9px Arial';ctx.fillText(String(pages.length),552,819);
    y=89;
    return ctx;
  }
  function line(value: string,style: 'section' | 'body' | 'small'='body') {
    const size={section:14,body:11,small:9}[style],leading=size+5;
    const setFont=()=>{ctx.fillStyle=style==='section'?'#224d3a':'#273b32';ctx.font=(style==='section'?'bold ':'')+size+'px Arial';};
    setFont();
    const chars=String(value);
    const maxWidth=525;
    const textLines=[];
    for(const paragraph of chars.split('\n')){
      let line='';
      for(const token of paragraph.split(/(?<=\s|\/)/)){
        if(ctx.measureText(line+token).width<=maxWidth){line+=token;continue;}
        if(line){textLines.push(line.trimEnd());line='';}
        for(const letter of token) {
          if(ctx.measureText(line+letter).width>maxWidth){textLines.push(line);line='';}
          line+=letter;
        }
      }
      textLines.push(line.trimEnd());
    }
    for(const s of textLines) {
      if(y>796){page();setFont();}
      ctx.fillText(s,35,y);
      y+=leading;
    }
  }
  ctx=page();
  const plan=document.createElement('canvas');
  renderPlan(plan,project,{width:527,height:358,density:2,checks});
  ctx.drawImage(plan,34,79,527,358);
  y=460;
  line('Смета  ·  '+purchaseNames[project.purchase],'section');
  line('Бюджет '+money(project.budget)+'   |   Итого '+money(estimate.total)+'   |   Остаток '+money(estimate.remaining));
  line('Позиция                                                  Габариты (см)                            Стоимость','small');
  for(const [i,row] of estimate.rows.entries()){
    if(y>767)page();
    ctx.fillStyle=i%2?'#f4f8f2':'#fbfcfa';ctx.fillRect(33,y-11,528,18);
    ctx.fillStyle='#273b32';ctx.font='11px Arial';
    ctx.fillText(row.item.name,38,y,230);ctx.fillText(row.item.w+' × '+row.item.d+' × '+row.item.h,291,y,114);
    ctx.fillText(money(row.item.price)+(row.overItem||row.overTotal?' · за лимитом':''),417,y,136);
    y+=18;
    if(row.product)line(row.product.storeName+' · '+row.product.storeUrl,'small');
    if(project.purchase==='tender'&&row.product?.commercialProposalUrl)line('КП: '+proposalLink(row.product.commercialProposalUrl),'small');
  }
  if(!estimate.rows.length)line('Закупочных позиций нет.');
  if(project.purchase==='tender'){
    y+=8;line('Реквизиты служебной закупки','section');
    for(const key of Object.keys(procurementFields) as (keyof Project['tender'])[])line(procurementFields[key]+' — '+project.tender[key]);
  }
  y+=8;line('Проверки планировки','section');
  if(!checks.issues.length)line('Замечания по плану отсутствуют.');
  for(const issue of checks.issues)line('• '+issue.text);
  line('Площадь '+audit.area.toFixed(1)+' м². Оценка освещённости '+audit.illuminance+' лк. Индекс планировки '+audit.safety+'%.');
  download(pdfFromCanvases(pages),'application/pdf','forma-plan-estimate.pdf');
}
