import {markNames,kindNames,sourceNames,purchaseNames,procurementFields,sampleProposal,projectFromTemplate,makeDemo,estimate,own,fromProduct,bounds,roomBounds,rectangle,id,money,readProject,saveProject,normalizeProject} from './model';
import {checkLayout,roomArea,validContour,validRoomContour,autoArrange,matchingProducts,cheaperAnalogue,suggestPurchases,furniturePlacementProblem,fitFurnitureToTemplate} from './geometryEngine';
import {auditRoom} from './auditEngine';
import {renderPlan,hitPlan,fitBackgroundToWorkspace} from './plan';
import {exportProject,exportCSV,exportXLSX,exportPDF} from './exports';
import {icon} from './icons';
import {createAccountSync} from './accountSync';
import {encodeFurnitureAsset,MAX_MODEL_BYTES,MAX_PROJECT_BYTES} from './furnitureAsset';
import type { Account } from './accountTypes';
import type { Background, DataSource, Furniture, FurnitureKind, Layer, Mark, MarkType, Point, Product, Project, RoomTemplate, Selection, Shape } from './types';
import type { PlanTransform } from './plan';
import type { SceneState } from './sceneState';
import type { PurchaseReason } from './geometryEngine';

type Tool = 'select' | 'contour' | 'vertices' | 'mark' | 'calibrate';
type Tab = 'catalog' | 'estimate' | 'audit';
type Submit = (values: FormData) => void | boolean | Promise<void | boolean>;
type DialogOptions = {save?: Submit; label?: string; actions?: Record<string, () => void>};
type Drag =
  | { kind: 'vertex'; index: number; transform: PlanTransform; start: Point; pointerStart: Point }
  | { kind: 'entity'; entity: Furniture | Mark; transform: PlanTransform; x: number; y: number; originX: number; originY: number; changed: boolean };

const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export function mountPlanner(root: HTMLElement, showScene: (scene: SceneState | null) => void): () => void {
  const events = new AbortController();
  const { signal } = events;
  const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const node = root.querySelector<T>('#' + id);
    if (!node) throw new Error('В интерфейсе отсутствует элемент ' + id);
    return node;
  };
  const esc = (value: unknown) => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c] ?? c);
  const svg = (key: string) => '<span aria-hidden="true">'+icon(key)+'</span>';
  const option = (value: string,label: string,selected: string) => '<option value="'+esc(value)+'"'+(selected===value?' selected':'')+'>'+esc(label)+'</option>';
  const options = (values: Record<string,string>,selected: string) => Object.entries(values).map(([v,label])=>option(v,label,selected)).join('');
  const field=(label: string,name: string,value: string | number,extra='')=>'<label>'+esc(label)+'<input name="'+esc(name)+'" value="'+esc(value)+'" '+extra+'></label>';
  const num=(label: string,name: string,value: number,min: number,max: number,step=1)=>field(label,name,value,'type="number" min="'+min+'" max="'+max+'" step="'+step+'" required');
  const select=(label: string,name: string,opts: string)=>'<label>'+esc(label)+'<select name="'+name+'">'+opts+'</select></label>';
  const note=(value: string,cls='muted')=>'<p class="'+cls+'">'+esc(value)+'</p>';
  const areaText=(n: number)=>n.toLocaleString('ru-RU',{maximumFractionDigits:2});
  const pairs=(a: string,b: string)=>'<div class="dimensions">'+a+b+'</div>';
  const textArea=(label: string,name: string,value: string)=>'<label>'+esc(label)+'<textarea name="'+name+'" maxlength="2000">'+esc(value)+'</textarea></label>';
  const checkbox=(label: string,name: string,value: boolean)=>'<label class="check-label"><input type="checkbox" name="'+name+'"'+(value?' checked':'')+'>'+esc(label)+'</label>';
  const btn=(label: string,action: string,style='secondary')=>'<button type="button" class="button '+style+'" data-action="'+action+'">'+esc(label)+'</button>';
  const safeUrl=(value: string)=>{
    try{const u=new URL(value,location.href);return ['http:','https:'].includes(u.protocol)?u.href:'';}catch{return '';}
  };
  const link=(label: string,url: string)=>{
    const href=safeUrl(url);
    return href?'<a target="_blank" rel="noopener noreferrer" href="'+esc(href)+'">'+esc(label)+'</a>':'';
  };
  const touchMedia=matchMedia('(max-width:767px)');
  const desktopMedia=matchMedia('(min-width:1024px)');
  const canvas=$<HTMLCanvasElement>('plan');
  const dialog=$<HTMLDialogElement>('dialog');
  const right=$('right-body');

  let project=projectFromTemplate();
  let products: Product[]=[],productFailure=false,checks=checkLayout(project),bill=estimate(project,products);
  let tab: Tab='catalog',selection: Selection | null=null,view: 2 | 3=2,zoom=1,cameraReset=0,transform: PlanTransform | null=null;
  let tool: Tool='select',vertices: Point[] | null=null,calibration: {first: Point | null} | null=null,drag: Drag | null=null,renderQueued=false;
  let activeVertex=-1,contourPreview: Point | null=null;
  let filter={search:'',category:''};
  let pendingSave=0,toastTimer=0,saveSequence=0,saveQueue=Promise.resolve(),submitDialog: Submit | undefined,backgroundPending: Background | null=null;
  let layerPanelClosed=touchMedia.matches;
  const undoStack: Project[]=[],redoStack: Project[]=[];
  let committedProject=structuredClone(project);
  let guestProject=structuredClone(project);
  let activeAccount: Account | null=null;
  let accountStatus='', accountConflict=false, accountHasProject=false, accountBusy=false;
  let boardPointer: number | null=null;
  const accountSync=createAccountSync(signal,{
    status: state=>{
      activeAccount=state.account;
      accountStatus=state.message;
      accountConflict=state.conflict;
      accountHasProject=state.hasCloudProject;
      $<HTMLButtonElement>('account').disabled=state.loading||accountBusy;
      $<HTMLElement>('account').setAttribute('aria-label',activeAccount?'Аккаунт':'Войти в аккаунт');
      const label=$('account').querySelector('.account-label');
      if(label)label.textContent=activeAccount?'Аккаунт':'Войти';
      root.querySelector<HTMLElement>('.workspace')!.inert=state.loading;
      $('save-status').textContent=state.message;
    },
    apply: (incoming,sameAccount)=>{
      const next=incoming??(activeAccount?projectFromTemplate('custom'):structuredClone(guestProject));
      if(sameAccount){
        selection=null;
        setTool('select',false);
        project=next;
      }else{
        replaceProject(next,false);
      }
      undoStack.length=0;redoStack.length=0;
      committedProject=structuredClone(project);
      change({save:false});
    },
    canApply: ()=>!dialog.open&&!drag&&!vertices&&boardPointer===null,
  });

  function recordChange() {
    undoStack.push(committedProject);
    if(undoStack.length>24)undoStack.shift();
    redoStack.length=0;
    committedProject=structuredClone(project);
  }
  function restoreChange(from: Project[],to: Project[]) {
    if(drag)return;
    const previous=from.pop();
    if(!previous)return;
    to.push(committedProject);
    committedProject=previous;
    project=structuredClone(committedProject);
    selection=null;
    setTool('select',false);
    change({history:false});
  }

  function toast(message: string) {
    if(signal.aborted)return;
    $('toast').textContent=message;
    $('toast').hidden=false;
    clearTimeout(toastTimer);
    toastTimer=window.setTimeout(()=>$('toast').hidden=true,4200);
  }
  function scheduleSave() {
    const snapshot=structuredClone(project);
    if(activeAccount){accountSync.changed(snapshot);return;}
    guestProject=snapshot;
    $('save-status').textContent='Сохранение…';
    clearTimeout(pendingSave);
    const number=++saveSequence;
    pendingSave=window.setTimeout(()=>{
      saveQueue=saveQueue.catch(()=>{}).then(()=>saveProject(snapshot)).then(()=>{
        if(!signal.aborted&&!activeAccount&&number===saveSequence)$('save-status').textContent='Сохранено на устройстве';
      }).catch(()=>{
        if(!signal.aborted&&!activeAccount&&number===saveSequence)$('save-status').textContent='Ошибка сохранения';
      });
    },180);
  }
  function queueRender() {
    if(renderQueued||signal.aborted)return;
    renderQueued=true;
    requestAnimationFrame(()=>{
      renderQueued=false;
      if(signal.aborted)return;
      if(view===3){
        const {room,items,layers}=project;
        showScene({
          project:{room:{...room},items:[...items],layers:{...layers}},
          checks,selection,zoom,cameraReset,selectItem,placeItem,openItem,showPlan:()=>changeView(2),
        });
      }else{
        showScene(null);
        transform=renderPlan(canvas,project,{zoom,selected:selection,checks,refresh:queueRender,
          drawing:vertices?{points:vertices,closed:tool==='vertices',active:activeVertex,preview:contourPreview}:null});
      }
    });
  }
  function selectionEntity() {
    const current=selection;
    if(!current)return;
    return current.type==='item'?project.items.find(x=>x.id===current.id):project.room.marks.find(x=>x.id===current.id);
  }
  function recheck() {
    checks=checkLayout(project);
    bill=estimate(project,products);
  }
  function change({sides=true,save=true,history=save}: {sides?: boolean; save?: boolean; history?: boolean}={}) {
    if(history)recordChange();
    recheck();
    if(sides)renderControls();
    else updateSummary();
    queueRender();
    if(save)scheduleSave();
  }
  const layers: Record<Layer, [string,string]>={furniture:['Мебель','sofa'],marks:['Инженерия','socket'],passages:['Проходы','layers'],background:['Подложка','image']};

  function renderControls() {
    const {room}=project;
    const area=room.points.length?areaText(roomArea(room.points)/10000)+' м²':'';
    $('project-name').textContent=room.name;
    $('editor-subtitle').textContent=area?room.name+' · '+area:room.name;
    $<HTMLSelectElement>('template').value=room.template;
    $<HTMLInputElement>('width').value=String(Math.round(room.w));$<HTMLInputElement>('depth').value=String(Math.round(room.d));
    $('area').textContent=area||'—';
    $<HTMLSelectElement>('mode').value=project.mode;$<HTMLSelectElement>('purchase-type').value=project.purchase;
    $<HTMLInputElement>('budget').value=String(project.budget);$<HTMLInputElement>('item-budget').value=project.itemBudget?String(project.itemBudget):'';
    $('purchase-fields').hidden=project.mode==='simple';
    $('tender').hidden=project.purchase!=='tender';
    $('layers').innerHTML=Object.entries(layers).map(([name,[label,i]])=>'<div class="layer">'+svg(i)+esc(label)+'<button class="toggle" type="button" data-layer="'+name+'" aria-label="'+esc(label)+'" aria-pressed="'+project.layers[name as Layer]+'"></button></div>').join('');
    $('background').innerHTML=svg('image')+(project.background?'Настроить подложку':'Подложка плана');
    $('view2').classList.toggle('active',view===2);$('view3').classList.toggle('active',view===3);
    $('view2').setAttribute('aria-pressed',String(view===2));$('view3').setAttribute('aria-pressed',String(view===3));
    $<HTMLButtonElement>('view3').disabled=!!vertices;
    $('zoom-reset').textContent=Math.round(zoom*100)+'%';
    $('select-tool').classList.toggle('active',tool==='select');
    $('walls-tool').classList.toggle('active',tool==='contour'||tool==='vertices');
    $('point-tool').classList.toggle('active',tool==='mark');
    $<HTMLButtonElement>('undo').disabled=!!vertices||!undoStack.length;
    $<HTMLButtonElement>('redo').disabled=!!vertices||!redoStack.length;
    $<HTMLSelectElement>('template').disabled=!!vertices;
    $<HTMLInputElement>('width').disabled=!!vertices;
    $<HTMLInputElement>('depth').disabled=!!vertices;
    updateContourControls();
    $('stage-hint').hidden=tool==='select'||!!vertices;
    const hints: Record<Tool,string>={select:'',contour:'',vertices:'',mark:'Щёлкните на плане, чтобы поставить точку.',calibrate:'Укажите '+(calibration?.first?'вторую':'первую')+' точку известного отрезка на подложке.'};
    $('stage-hint').textContent=hints[tool]||'';
    canvas.hidden=view===3;
    canvas.style.cursor=tool==='select'?'default':'crosshair';
    $('sheet-toggle').setAttribute('aria-expanded',String(!layerPanelClosed));
    $('sheet-toggle').setAttribute('aria-label',layerPanelClosed?'Развернуть настройки':'Свернуть настройки');
    $('settings-body').closest('.left-panel')?.classList.toggle('settings-closed',layerPanelClosed);
    for(const button of $('tabs').querySelectorAll<HTMLElement>('[data-tab]')) {
      button.classList.toggle('active',button.dataset.tab===tab);
      button.setAttribute('aria-current',button.dataset.tab===tab?'true':'false');
    }
    updateSummary();
    renderRight();
  }
  function updateSummary() {
    $('issue-count').textContent=checks.issues.length?String(checks.issues.length):'';
    $('issue-count').hidden=checks.issues.length===0;
    $('issue-count').classList.toggle('has-issues',checks.issues.length>0);
    $('total').textContent=money(bill.total);
    const status=$('budget-status');
    status.textContent=project.mode==='simple'?'Свободная расстановка':bill.remaining>=0?'Остаток '+money(bill.remaining):'Перерасход '+money(-bill.remaining);
    status.classList.toggle('over',project.mode==='purchase'&&bill.remaining<0);
  }
  function renderRight() {
    const scroll=right.scrollTop;
    if(tab==='catalog')renderCatalog();
    if(tab==='estimate')renderEstimate();
    if(tab==='audit')renderAudit();
    right.scrollTop=scroll;
  }
  function renderCatalog() {
    if(project.mode==='simple') {
      right.innerHTML='<div class="detail-list">'+Object.entries(kindNames).map(([kind,name])=>'<article class="detail-card"><h3>'+esc(name)+'</h3>'+btn('Добавить блок','block:'+kind,'outline small')+'</article>').join('')+'</div>';
      return;
    }
    const offered=products.filter(p=>p.inStock&&p.purchaseType===project.purchase);
    const categories=[...new Set(offered.map(p=>p.category))].sort();
    const materials=[...new Set(offered.map(p=>p.material))].sort();
    right.innerHTML='<div class="catalog-tools"><label class="search">'+svg('search')+'<input id="catalog-search" type="search" aria-label="Поиск мебели" placeholder="Поиск мебели" value="'+esc(filter.search)+'"></label><div class="catalog-filters">'+
      '<select id="category-filter" aria-label="Категория мебели">'+option('','Все категории',filter.category)+categories.map(v=>option(v,v,filter.category)).join('')+'</select>'+
      '<select id="material-filter" aria-label="Материал мебели">'+option('','Все материалы',project.material)+materials.map(v=>option(v,v,project.material)).join('')+'</select></div></div>'+
      '<div class="catalog-caption"><span id="catalog-count"></span><span title="Цены и наличие демонстрационные. Ссылки открывают поиск по площадкам.">Демо-каталог</span></div><div id="catalog-list" class="catalog-list"></div>';
    $<HTMLInputElement>('catalog-search').addEventListener('input',()=>{filter.search=$<HTMLInputElement>('catalog-search').value;renderCatalogList();}, {signal});
    $<HTMLSelectElement>('category-filter').addEventListener('change',()=>{filter.category=$<HTMLSelectElement>('category-filter').value;renderCatalogList();}, {signal});
    $<HTMLSelectElement>('material-filter').addEventListener('change',()=>{project.material=$<HTMLSelectElement>('material-filter').value;renderCatalogList();scheduleSave();}, {signal});
    renderCatalogList();
  }
  function renderCatalogList() {
    const term=filter.search.trim().toLocaleLowerCase('ru');
    const list=products.filter(p=>p.inStock&&p.purchaseType===project.purchase&&(!filter.category||filter.category===p.category)&&
      (!project.material||project.material===p.material)&&(!term||[p.name,p.category,p.purpose,p.subcategory,p.style,p.material].join(' ').toLocaleLowerCase('ru').includes(term)));
    $('catalog-count').textContent='Найдено: '+list.length;
    if(!list.length) {
      $('catalog-list').innerHTML=note(productFailure?'Каталог не загрузился. Повторите попытку или добавьте мебель вручную.':'По текущим фильтрам ничего не найдено.')+(productFailure?btn('Повторить загрузку','reload-products','outline'):'');
      return;
    }
    $('catalog-list').innerHTML=list.map(p=>{
      const over=project.itemBudget>0&&p.price>project.itemBudget;
      return '<article class="product-card"><div class="product-art" aria-hidden="true">'+icon(p.kind==='desk'?'table':p.kind)+'</div>'+
      '<div class="product-info"><button type="button" data-action="product:'+p.id+'">'+esc(p.name)+'</button><small>'+esc(p.material)+' · '+p.dimensions.w+' × '+p.dimensions.d+' см</small><strong>'+money(p.price)+'</strong>'+
      (over?'<small>Выше лимита позиции</small>':'')+'</div>'+
      '<button type="button" class="icon-button" data-action="buy:'+p.id+'" aria-label="Добавить '+esc(p.name)+'" title="Добавить на план">'+icon('plus')+'</button></article>';
    }).join('');
  }
  function renderEstimate() {
    const noRows=!bill.rows.length;
    right.innerHTML='<div class="detail-list">'+
      '<article class="detail-card '+(bill.remaining<0?'warn':'good')+'"><h3>'+esc(purchaseNames[project.purchase])+'</h3>'+note('В лимиты вошло '+money(bill.allocated)+' из '+money(bill.total)+'.')+
      note('Цены, наличие и поставщики в каталоге демонстрационные. Для актуальных предложений нужен API.')+
      '<div class="detail-actions">'+btn('Подобрать мебель','suggest','outline small')+(project.purchase==='tender'?btn('Реквизиты','tender','outline small'):'')+'</div></article>'+
      (noRows?note('Добавьте товары из каталога или укажите цену позиции вручную.'):'')+
      bill.rows.map(({item,product,overItem,overTotal,wrongMode})=>'<article class="detail-card '+(overItem||overTotal||wrongMode?'warn':'')+'"><h3>'+esc(item.name)+'</h3>'+
        note(item.w+' × '+item.d+' × '+item.h+' см · '+money(item.price))+
        (product?note(product.storeName+' · '+(product.inStock?'В наличии · демо':'Нет в наличии · демо')):'')+
        (overItem?note('Выше лимита на позицию.'):overTotal?note('Выше остатка общего бюджета.'):'')+
        (wrongMode?note('Товар относится к другому способу закупки.'):'')+
        '<div class="detail-actions">'+btn('Править','edit:'+item.id,'outline small')+btn('Аналог дешевле','replace:'+item.id,'outline small')+'</div></article>').join('')+'</div>';
  }
  function renderAudit() {
    const hasWalls=project.room.points.length>0;
    const data=auditRoom(project,checks);
    right.innerHTML='<div class="detail-list"><article class="detail-card '+(checks.issues.length?'warn':'good')+'"><h3>'+(!checks.issues.length?'Замечаний по плану нет':'Замечания по плану: '+checks.issues.length)+'</h3>'+
      note('Минимальный проход '+project.minPass+' см · индекс планировки '+data.safety+'%')+'</article>'+
      checks.issues.map((issue,i)=>'<button type="button" class="menu-choice" data-action="issue:'+i+'">'+esc(issue.text)+'</button>').join('')+
      (hasWalls?'<article class="detail-card"><h3>Свет и вентиляция</h3>'+note('Оценка освещённости '+data.illuminance+' лк · ориентир проекта '+data.lightTarget+' лк.')+
      note('Объём '+areaText(data.volume)+' м³ · точек вентиляции '+data.vents+'.')+
      (data.co2!==null?note('Без воздухообмена расчётная концентрация CO₂ достигнет 1000 ppm примерно за '+data.co2+' мин. Производительность вентиляции в расчёт не включена.'):'')+
      '</article>'+
      (data.isOffice?'<article class="detail-card"><h3>Офисный чек-лист</h3>'+
      note(data.perDesk===null?'Добавьте рабочие столы для расчёта площади.':'Площадь на рабочее место '+areaText(data.perDesk)+' м² · ориентир проекта от 4,5 м².')+
      note(data.minGap===null?'Нет замеров узких промежутков между предметами.':'Наименьший измеренный проход '+Math.round(data.minGap)+' см · ориентир проекта 80 см.')+
      (data.nearestWindow===null?'':note('От ближайшего рабочего стола до окна '+data.nearestWindow+' см.'))+
      note('Чек-лист предназначен для предварительной оценки.')+'</article>':''):note('Нарисуйте контур стен для расчёта площади, освещённости и вентиляции.'))+'</div>';
  }
  function showDialog(title: string,body: string,{save,label='Сохранить',actions={}}: DialogOptions={}) {
    if(dialog.open)dialog.close();
    $('dialog-title').textContent=title;
    $('dialog-body').innerHTML=body;
    $('dialog-actions').innerHTML=save?'<button type="button" id="cancel-dialog" class="button secondary">Отмена</button><button type="submit" class="button primary">'+esc(label)+'</button>':'';
    submitDialog=save;
    root.querySelector('#cancel-dialog')?.addEventListener('click',()=>dialog.close(), {signal});
    for(const el of dialog.querySelectorAll<HTMLElement>('[data-do]'))el.addEventListener('click',()=>actions[el.dataset.do ?? '']?.(), {signal});
    dialog.showModal();
  }
  const choice=(key: string,title: string,desc='')=>'<button type="button" class="menu-choice" data-do="'+key+'"><strong>'+esc(title)+'</strong>'+(desc?note(desc):'')+'</button>';
  const val=(fd: FormData,key: string)=>String(fd.get(key)??'').trim();
  const number=(fd: FormData,key: string)=>Number(fd.get(key));
  const formSource=(fd: FormData): DataSource=>{
    const source=val(fd,'source');
    return own(sourceNames,source)?source:'manual';
  };
  const srcOptions=(value: DataSource)=>options(sourceNames,value);
  $('dialog-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!submitDialog)return;
    const handler=submitDialog;
    try {
      const result=await handler(new FormData($<HTMLFormElement>('dialog-form')));
      if(!signal.aborted&&result!==false&&handler===submitDialog&&dialog.open)dialog.close();
    } catch(error) {toast(errorMessage(error,'Не удалось выполнить действие.'));}
  }, {signal});
  $('dialog-close').addEventListener('click',()=>dialog.close(), {signal});
  dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();}, {signal});

  function accountDialog() {
    if(accountBusy)return;
    if(!activeAccount){
      showDialog('Аккаунт',note('Войдите на телефоне и компьютере под одним email, чтобы продолжить работу с проектом.')+
        choice('login','Войти')+choice('register','Создать аккаунт'),
        {actions:{login:()=>accountForm('login'),register:()=>accountForm('register')}});
      return;
    }
    const errorNeedsLogin=accountStatus.startsWith('Сеанс завершён');
    const actions: Record<string,()=>void>={
      sync:()=>{dialog.close();void accountSync.refresh();},
      transfer:()=>{dialog.close();replaceProject(structuredClone(guestProject));},
      local:()=>{dialog.close();accountSync.resolveConflict(true);},
      remote:()=>showDialog('Открыть версию с сервера?',note('Локальные правки в аккаунте будут заменены. Их можно предварительно скачать в JSON.'),{
        label:'Открыть версию с сервера',save:()=>{dialog.close();accountSync.resolveConflict(false);}}),
      json:()=>{exportProject(project);toast('Локальная версия скачивается');},
      relogin:()=>accountForm('login'),
      logout:()=>{void performAccountAction(()=>accountSync.signOut());},
    };
    showDialog('Аккаунт',note(activeAccount.email)+note(accountStatus)+
      (accountConflict?
        note('Этот проект изменился на другом устройстве. Выберите версию, которую хотите сохранить.')+
        choice('local','Сохранить версию с этого устройства')+choice('remote','Открыть версию с сервера')+choice('json','Скачать локальную версию JSON'):
        errorNeedsLogin?choice('relogin','Войти снова'):
        choice('sync','Синхронизировать сейчас')+
        (!accountHasProject?choice('transfer','Перенести локальный проект','Скопировать гостевой проект «'+guestProject.room.name+'» в аккаунт.') : ''))+
      choice('logout','Выйти из аккаунта'),{actions});
  }

  async function performAccountAction(action: ()=>Promise<void>) {
    if(accountBusy)return false;
    accountBusy=true;
    $<HTMLButtonElement>('account').disabled=true;
    const submit=dialog.querySelector<HTMLButtonElement>('button[type=submit]');
    if(submit)submit.disabled=true;
    try {
      await action();
      if(!signal.aborted&&dialog.open)dialog.close();
    } catch(error) {
      toast(error instanceof TypeError || error instanceof DOMException
        ? 'Не удалось связаться с сервером.'
        : errorMessage(error,'Не удалось выполнить действие.'));
    } finally {
      accountBusy=false;
      if(!signal.aborted){
        $<HTMLButtonElement>('account').disabled=false;
        if(submit)submit.disabled=false;
      }
    }
    return false;
  }

  function accountForm(action: 'login' | 'register') {
    const registering=action==='register';
    const title=registering?'Создать аккаунт':'Войти в аккаунт';
    showDialog(title,field('Email','email',activeAccount?.email??'','type="email" autocomplete="username" maxlength="254" required')+
      field('Пароль','password','','type="password" minlength="10" maxlength="128" required autocomplete="'+(registering?'new-password':'current-password')+'"')+
      (registering?note('Минимум 10 символов. Сохраните пароль в менеджере паролей.'):''),
      {label:registering?'Зарегистрироваться':'Войти',save:fd=>performAccountAction(async ()=>{
        const next=await accountSync.signIn(action,val(fd,'email'),String(fd.get('password')??''));
        if(signal.aborted)return;
        dialog.close();
        await accountSync.activate(next);
        toast(registering?'Аккаунт создан. Локальный проект можно перенести через меню аккаунта.':'Вы вошли в аккаунт.');
      })});
  }

  function roomDialog() {
    const r=project.room;
    showDialog('Параметры комнаты',field('Название','name',r.name,'required maxlength="100"')+
      pairs(num('Ширина, см','w',Math.round(r.w),100,2000),num('Длина, см','d',Math.round(r.d),100,2000))+
      pairs(num('Высота потолка, см','h',r.h,180,800),num('Людей в комнате','people',r.people,0,200))+
      pairs(num('Минимальный проход, см','minPass',project.minPass,60,150),select('Источник данных','source',srcOptions(r.source)))+
      textArea('Пожелания к расстановке','wishes',project.wishes)+note('Например: хочу рабочий стол у окна.')+checkbox('Габариты проверены','verified',r.verified),{save:fd=>{
        resizeRoom(number(fd,'w'),number(fd,'d'));
        Object.assign(r,{name:val(fd,'name'),h:number(fd,'h'),people:number(fd,'people'),source:formSource(fd),verified:fd.has('verified')});
        project.minPass=number(fd,'minPass');project.wishes=val(fd,'wishes');change();
      }});
  }
  function resizeRoom(w: number,d: number) {
    const r=project.room,b=roomBounds(r);
    if(w===Math.round(r.w)&&d===Math.round(r.d))return;
    const xRatio=w/(b.maxX-b.minX), yRatio=d/(b.maxY-b.minY);
    if(project.room.template!=='custom'){
      r.marks=r.marks.map(m=>({...m,x:b.minX+(m.x-b.minX)*xRatio,y:b.minY+(m.y-b.minY)*yRatio}));
    }
    r.points=r.points.map(([x,y])=>[b.minX+(x-b.minX)*xRatio,b.minY+(y-b.minY)*yRatio]);
    r.w=w;r.d=d;r.verified=false;
  }
  function useTemplate(key: RoomTemplate) {
    $<HTMLSelectElement>('template').value=project.room.template;
    if(key===project.room.template)return;

    const custom=key==='custom';
    const apply=()=>{
      if(custom){
        project.room=projectFromTemplate('custom').room;
        project.items=[];
        view=2;
      }else{
        const room=projectFromTemplate(key).room;
        const {items,blocked}=fitFurnitureToTemplate(project,room);
        if(blocked.length){
          showDialog('Мебель не помещается',note('Освободите место или выберите комнату побольше.')+
            blocked.map(entry=>note(entry.reason)).join(''));
          return false;
        }
        project.room=room;
        project.items=items;
      }
      project.background=null;
      backgroundPending=null;
      selection=null;
      setTool('select',false);
      dialog.close();
      change();
      return true;
    };
    if(project.items.length||project.background||custom&&(project.room.points.length||project.room.marks.length)){
      const description=custom
        ? 'Стены, мебель, инженерные точки и подложка будут убраны. План можно вернуть кнопкой «Отменить».'
        : 'Новый шаблон заменит контур и инженерные точки и уберёт подложку. Мебель, которая выходит за новые стены, будет переставлена туда, где она помещается.';
      showDialog(custom?'Начать с пустого плана?':'Сменить шаблон комнаты?',note(description),
        {save:apply,label:custom?'Создать пустую комнату':'Сменить шаблон'});
    }else apply();
  }
  function replaceProject(newProject: Project,save=true) {
    project=newProject;selection=null;zoom=1;cameraReset++;filter={search:'',category:''};tab='catalog';
    setTool('select',false);change({save});
  }
  function demoDialog() {
    showDialog('Проекты',note('Текущий план можно скачать через экспорт JSON или вернуть кнопкой «Отменить».')+
      choice('blank','Новая комната','Начните с пустого плана и нарисуйте контур стен.')+
      choice('existing','Комната по фото или плану','Загрузите подложку, откалибруйте размеры и обведите стены.')+
      (products.length?choice('living','Демо · Квартира','Гостиная с собственной мебелью и бюджетом 80 000 ₽.')+
      choice('office','Демо · Офис на 4 места','Служебная закупка, реквизиты и инженерные проверки.'):''),
      {actions:{
        blank:()=>{dialog.close();view=2;replaceProject(projectFromTemplate('custom'));},
        existing:()=>{dialog.close();view=2;replaceProject(projectFromTemplate('custom'));backgroundPending=null;backgroundDialog();},
        living:()=>{dialog.close();replaceProject(makeDemo('living',products));},
        office:()=>{dialog.close();replaceProject(makeDemo('office',products));}
      }});
  }
  function addDialog() {
    showDialog('Добавить мебель',
      choice('own','Своя мебель','Задайте размеры и при необходимости прикрепите 3D-модель.')+
      choice('block','Блок по размерам','Создайте позицию для расстановки или подбора товара.')+
      choice('catalog','Из каталога','Подберите позицию по бюджету и материалу.')+
      (project.items.length?choice('clear','Очистить план от мебели','Сохранить контур и инженерные точки.'):''),
    {actions:{
      own:()=>itemDialog(null,true),
      block:()=>itemDialog(null,false),
      catalog:()=>{dialog.close();project.mode='purchase';change();openTab('catalog',true);},
      clear:()=>showDialog('Удалить всю мебель?',note('Операция уберёт из текущего проекта '+project.items.length+' предметов.'),{label:'Удалить мебель',save:()=>{project.items=[];selection=null;change();}})
    }});
  }
  function baseItem(kind: FurnitureKind='other',owned=true): Furniture {
    const size={sofa:[200,85,80],table:[105,55,43],desk:[120,60,75],chair:[48,50,85],shelf:[70,30,160],bed:[163,205,85],cabinet:[85,43,145],other:[75,55,70]}[kind];
    return {id:id(),name:kind==='other'?'':kindNames[kind],kind,w:size[0],d:size[1],h:size[2],x:30,y:30,angle:0,price:0,owned,productId:'',shape:'rectangle',material:'',source:'manual',verified:false,clearance:kind==='cabinet'?55:0};
  }
  function itemDialog(existing: Furniture | null,owned=true,kind: FurnitureKind='other') {
    const item=existing||baseItem(kind,owned);
    const editedProject=project;
    let importing=false;
    showDialog(existing?'Свойства мебели':'Добавить мебель',field('Название','name',item.name,'required maxlength="150"')+
      pairs(select('Тип','kind',options(kindNames,item.kind)),select('Форма','shape',options({rectangle:'Прямоугольник',oval:'Овал'},item.shape)))+
      pairs(num('Ширина, см','w',item.w,5,2000),num('Глубина, см','d',item.d,5,2000))+
      pairs(num('Высота, см','h',item.h,5,800),num('Зона открывания спереди, см','clearance',item.clearance||0,0,300))+
      pairs(num('Координата X, см','x',Math.round(item.x),-4000,4000),num('Координата Y, см','y',Math.round(item.y),-4000,4000))+
      pairs(select('Поворот','angle',options({'0':'0°','90':'90°','180':'180°','270':'270°'},String(item.angle))),field('Материал','material',item.material,'maxlength="100"'))+
      pairs(num('Цена, ₽','price',item.price,0,100000000,.01),select('Источник данных','source',srcOptions(item.source)))+
      '<label>3D-модель, GLB до 5 МБ<input name="model" type="file" accept=".glb,model/gltf-binary"></label>'+
      note('Загрузите GLB со встроенными текстурами. Размеры модели подгоняются под габариты предмета.')+
      (item.modelAsset?note('Загружена модель «'+item.modelAsset.name+'».')+checkbox('Убрать загруженную модель','remove-model',false):'')+
      checkbox('Уже есть в комнате','owned',item.owned)+checkbox('Размеры и сведения проверены','verified',item.verified)+
      (existing?'<div class="detail-actions">'+choice('delete','Удалить предмет')+(!item.owned?choice('match','Подобрать по размерам'):'')+'</div>':''),
    {label:existing?'Сохранить':'Добавить',actions:{
      delete:()=>{project.items=project.items.filter(i=>i.id!==item.id);selection=null;dialog.close();change();toast('Предмет удалён');},
      match:()=>matchDialog(item)
    },save:async fd=>{
      if(importing)return false;
      if(!existing&&project.items.length>=100){toast('В проекте уже 100 предметов.');return false;}
      const next: Furniture={...item,name:val(fd,'name'),kind:val(fd,'kind') as FurnitureKind,shape:val(fd,'shape') as Shape,material:val(fd,'material'),source:formSource(fd),verified:fd.has('verified'),owned:fd.has('owned')};
      for(const key of ['w','d','h','x','y','clearance','angle','price'] as const)next[key]=number(fd,key);
      if(fd.has('remove-model'))delete next.modelAsset;
      const file=fd.get('model');
      if(file instanceof File&&file.name){
        if(!/\.glb$/i.test(file.name)||!file.size||file.size>MAX_MODEL_BYTES){toast('Выберите файл GLB размером до 5 МБ.');return false;}
        const handler=submitDialog;
        importing=true;
        try {
          const bytes=await file.arrayBuffer();
          const {loadFurnitureModel}=await import('./furnitureAssetLoader');
          const model=await loadFurnitureModel(bytes);
          model.dispose();
          if(signal.aborted||project!==editedProject||!dialog.open||submitDialog!==handler)return false;
          next.modelAsset=encodeFurnitureAsset(file.name,bytes);
          const items=[...project.items.filter(entry=>entry.id!==item.id),next];
          if(new Blob([JSON.stringify({...project,items},null,2)]).size>MAX_PROJECT_BYTES){
            toast('С этой моделью размер проекта превышает 35 МБ. Выберите более компактный файл.');return false;
          }
        }catch(error){
          if(dialog.open&&submitDialog===handler)toast(errorMessage(error,'Не удалось открыть модель GLB.'));
          return false;
        }finally{importing=false;}
      }
      if(signal.aborted)return false;
      if(next.owned)next.price=0;
      if(existing)project.items=project.items.map(i=>i.id===next.id?next:i);
      else project.items.push(next);
      selection={type:'item',id:next.id};project.layers.furniture=true;change();
    }});
  }
  function replaceItem(item: Furniture,p: Product) {
    const replaced=fromProduct(p,{id:item.id,x:item.x,y:item.y,angle:item.angle});
    project.items=project.items.map(i=>i.id===item.id?replaced:i);
    selection={type:'item',id:item.id};dialog.close();change();toast('Заменено на '+p.name);
  }
  function matchDialog(item: Furniture) {
    const candidates=matchingProducts(project,item,products);
    showDialog('Подбор по габаритам',note('Подбор до '+item.w+' × '+item.d+' × '+item.h+' см с учётом бюджета и положения на плане.')+
      (candidates.length?candidates.map(p=>choice(p.id,p.name,p.dimensions.w+' × '+p.dimensions.d+' × '+p.dimensions.h+' см · '+money(p.price))).join(''):note('В каталоге нет позиций, которые подходят по размерам, бюджету и условиям закупки.')),
      {actions:Object.fromEntries(candidates.map(p=>[p.id,()=>replaceItem(item,p)]))});
  }
  function productDialog(p: Product) {
    showDialog(p.name,
      note(p.category+' · '+p.purpose+' · '+p.style)+note(p.material+' · '+p.color+' · '+p.dimensions.w+' × '+p.dimensions.d+' × '+p.dimensions.h+' см')+
      note(money(p.price)+' · '+p.manufacturer+' · '+(p.inStock?'В наличии':'Нет в наличии')+' · демо-данные')+
      note('Источник: '+sourceNames[p.dataSource]+'. '+(p.isVerified?'Данные проверены.':'Данные требуют проверки.'))+
      link(p.storeName,p.storeUrl)+(p.commercialProposalUrl?link('Открыть образец КП',p.commercialProposalUrl):''),
    {save:()=>buy(p),label:'Добавить на план'});
  }
  function buy(p: Product) {
    if(!p.inStock){toast('По данным каталога товара нет в наличии.');return false;}
    if(project.items.length>=100){toast('В проекте уже 100 предметов.');return false;}
    const b=roomBounds(project.room),item=fromProduct(p,{x:Math.round(b.minX+35+project.items.length%7*9),y:Math.round(b.minY+(b.maxY-b.minY)*.45)});
    project.items.push(item);project.layers.furniture=true;selection={type:'item',id:item.id};change();
    toast(p.name+' добавлен на план');
    return true;
  }
  function tenderDialog() {
    const requisites=(Object.entries(procurementFields) as [keyof Project['tender'],string][]).map(([key,label])=>key==='reason'?textArea(label,key,project.tender[key]).replace('<textarea','<textarea required'):
      field(label,key,project.tender[key],key==='proposal'?'required maxlength="2000"':'required maxlength="250"')).join('');
    showDialog('Реквизиты служебной закупки',requisites,{save:fd=>{
      const proposal=val(fd,'proposal');
      if(!(/^https?:\/\//i.test(proposal)&&safeUrl(proposal) || proposal===sampleProposal)) {
        toast('Укажите ссылку на КП с https:// или http://.');return false;
      }
      for(const key of Object.keys(procurementFields) as (keyof Project['tender'])[])project.tender[key]=val(fd,key);
      change();toast('Реквизиты сохранены');
    }});
  }
  function documentReady() {
    if(project.mode==='purchase'&&project.purchase==='tender'&&((Object.keys(procurementFields) as (keyof Project['tender'])[]).some(key=>!project.tender[key]?.trim())||!safeUrl(project.tender.proposal))) {
      tenderDialog();toast('Заполните реквизиты для выгрузки служебной сметы.');return false;
    }
    return true;
  }
  function exportDialog() {
    const report=(t: 'pdf' | 'xlsx' | 'csv')=>()=>{
      if(!documentReady())return;
      dialog.close();
      if(t==='pdf')exportPDF(project,bill,checks,auditRoom(project,checks));
      if(t==='xlsx')exportXLSX(project,bill,checks);
      if(t==='csv')exportCSV(project,bill,checks);
      toast(t.toUpperCase()+' готов к скачиванию');
    };
    showDialog('Экспорт и импорт проекта',
      choice('pdf','PDF — план и смета','2D-план, позиции, реквизиты и результаты проверок.')+
      choice('xlsx','Excel — смета','Таблица закупок в формате XLSX.')+
      choice('csv','CSV — смета','Текстовая таблица для Excel и других редакторов.')+
      choice('json','Скачать проект JSON','Все размеры, позиции, параметры и подложка.')+
      choice('import','Открыть проект JSON','Заменяет текущий проект после проверки файла.'),
      {actions:{pdf:report('pdf'),xlsx:report('xlsx'),csv:report('csv'),
        json:()=>{dialog.close();exportProject(project);toast('Проект JSON готов к скачиванию');},
        import:()=>{dialog.close();$('import-file').click();}
      }});
  }
  async function resizeImage(file: File,max: number) {
    if(file.size>35*1024*1024)throw new Error('Изображение должно быть меньше 35 МБ.');
    const url=URL.createObjectURL(file);
    try {
      const img=new Image();
      await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error('Формат изображения не поддерживается. Используйте JPG, PNG или WebP.'));img.src=url;});
      const scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
      const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
      const ctx=c.getContext('2d');
      if(!ctx)throw new Error('Не удалось обработать изображение.');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
      return c.toDataURL('image/jpeg',.84);
    } finally {URL.revokeObjectURL(url);}
  }
  function workspaceBackgroundSize(w: number,d: number) {
    const workspace=$('canvas-wrap');
    return fitBackgroundToWorkspace(project.room,workspace.clientWidth,workspace.clientHeight,w,d);
  }
  function backgroundDialog() {
    const bg=backgroundPending||project.background;
    const file=()=>{dialog.close();$('background-file').click();};
    const camera=()=>{dialog.close();$('background-camera').click();};
    const capture=touchMedia.matches?choice('camera','Снять на камеру'):'';
    if(!bg){
      showDialog('Подложка плана',note('Загрузите план, схему или фото комнаты. После загрузки можно выставить масштаб и обвести стены вручную.')+
        choice('file','Выбрать изображение')+capture,{actions:{file,camera}});
      return;
    }
    showDialog('Подложка плана',pairs(num('Ширина изображения, см','w',Math.round(bg.w),20,4000),num('Длина изображения, см','d',Math.round(bg.d),20,4000))+
      pairs(num('Смещение X, см','x',Math.round(bg.x),-4000,4000),num('Смещение Y, см','y',Math.round(bg.y),-4000,4000))+
      num('Непрозрачность, %','opacity',Math.round(bg.opacity*100),5,100)+
      note('Для калибровки укажите две точки отрезка с известной длиной.')+
      '<div class="detail-actions">'+choice('calibrate','Калибровать на плане')+choice('fit','Вписать в рабочую область')+choice('file','Заменить изображение')+capture+choice('remove','Убрать подложку')+'</div>',
      {actions:{
        calibrate:()=>{project.background=bg;project.layers.background=true;backgroundPending=null;dialog.close();calibration={first:null};setTool('calibrate');change();},
        fit:()=>{dialog.close();saveBackground({...bg,...workspaceBackgroundSize(bg.w,bg.d)});},
        file,camera,
        remove:()=>{project.background=null;backgroundPending=null;dialog.close();change();}
      },save:fd=>{
        saveBackground({...bg,w:number(fd,'w'),d:number(fd,'d'),x:number(fd,'x'),y:number(fd,'y'),opacity:number(fd,'opacity')/100});
      }});
  }
  function saveBackground(background: Background) {
    project.background=background;
    project.layers.background=true;
    backgroundPending=null;
    view=2;
    change();
  }
  function applyCalibration(point: Point) {
    if(!calibration||!project.background)return;
    if(!calibration.first){calibration.first=point;renderControls();return;}
    const first=calibration.first, distance=Math.hypot(point[0]-first[0],point[1]-first[1]);
    if(distance<5){toast('Выберите точки на расстоянии не менее 5 см.');return;}
    showDialog('Калибровка подложки',num('Фактическая длина отрезка, см','length',Math.round(distance),10,4000),{save:fd=>{
      const f=number(fd,'length')/distance;
      const bg=project.background;
      if(!bg)return false;
      if(bg.w*f>4000||bg.d*f>4000||bg.w*f<20||bg.d*f<20){toast('Размер подложки должен быть от 20 до 4000 см.');return false;}
      Object.assign(bg,{x:first[0]+(bg.x-first[0])*f,y:first[1]+(bg.y-first[1])*f,w:bg.w*f,d:bg.d*f});
      setTool('select',false);change();
    }});
  }
  let markType: MarkType='door';
  function markMenu() {
    showDialog('Инженерная точка',Object.entries(markNames).map(([key,name])=>choice(key,name)).join(''),
      {actions:Object.fromEntries(Object.keys(markNames).map(key=>[key,()=>{markType=key as MarkType;dialog.close();setTool('mark');}]))});
  }
  function markDialog(mark: Mark | null,at: Point=[0,0]) {
    const point: Mark=mark||{id:id(),type:markType,x:at[0],y:at[1],size:markType==='door'?90:markType==='window'?140:markType==='light'?1600:20,angle:0,side:1,source:'manual',verified:false};
    const useSize=['door','window','light'].includes(point.type);
    showDialog(markNames[point.type],
      pairs(num('Координата X, см','x',Math.round(point.x),-4000,4000),num('Координата Y, см','y',Math.round(point.y),-4000,4000))+
      (useSize?num(point.type==='light'?'Световой поток, лм':'Ширина, см','size',point.size,point.type==='light'?1:10,point.type==='light'?50000:2000):'')+
      (['door','window'].includes(point.type)?num('Угол, °','angle',point.angle,-360,360):'')+
      (point.type==='door'?select('Сторона открывания','side',options({'1':'По часовой стрелке','-1':'Против часовой стрелки'},String(point.side))):'')+
      select('Источник данных','source',srcOptions(point.source))+checkbox('Точка проверена','verified',point.verified)+(mark?choice('delete','Удалить точку'):''),
      {actions:{delete:()=>{project.room.marks=project.room.marks.filter(m=>m.id!==point.id);selection=null;dialog.close();change();}},save:fd=>{
        const updated={...point,x:number(fd,'x'),y:number(fd,'y'),source:formSource(fd),verified:fd.has('verified')};
        if(useSize)updated.size=number(fd,'size');
        if(['door','window'].includes(point.type))updated.angle=number(fd,'angle');
        if(point.type==='door')updated.side=number(fd,'side');
        if(mark)project.room.marks=project.room.marks.map(m=>m.id===mark.id?updated:m);
        else project.room.marks.push(updated);
        project.layers.marks=true;selection={type:'mark',id:point.id};setTool('select',false);change();
      }});
  }
  function wallMenu() {
    if(vertices){$('contour-save').focus();return;}
    const hasWalls=project.room.points.length>0;
    showDialog('Контур стен',choice('draw','Нарисовать новый контур','Отметьте углы комнаты по порядку на плане.')+
      (hasWalls?choice('move','Изменить текущий контур','Переместите, добавьте или удалите вершины стен.'):'')+choice('resize','Параметры комнаты')+
      choice('reset','Прямоугольный контур','Создать прямоугольник по текущей ширине и длине.'),{actions:{
        resize:roomDialog,
        move:()=>startContour('vertices'),
        draw:()=>startContour('contour'),
        reset:()=>{
          const apply=()=>{
            const {minX,minY}=roomBounds(project.room);
            const points=rectangle(project.room.w,project.room.d).map(([x,y]): Point=>[minX+x,minY+y]);
            if(!applyContour(points))return false;
            dialog.close();change();
          };
          if(hasWalls)showDialog('Заменить контур прямоугольником?',note('Новый контур будет построен по текущей ширине и длине.'),{label:'Заменить контур',save:apply});
          else apply();
        }
      }});
  }
  function startContour(next: 'contour' | 'vertices') {
    dialog.close();
    selection=null;
    activeVertex=-1;
    contourPreview=null;
    vertices=next==='vertices'?project.room.points.map(p=>[...p]):[];
    setTool(next);
    canvas.focus({preventScroll:true});
  }
  function updateContourControls() {
    $('contour-controls').hidden=!vertices;
    if(!vertices)return;
    $('contour-hint').textContent=tool==='contour'
      ? 'Отметьте углы по порядку. Нажмите первую вершину, чтобы замкнуть контур.'
      : 'Перетащите вершину или нажмите на стену, чтобы добавить новую.';
    const remove=$<HTMLButtonElement>('contour-remove');
    remove.textContent=tool==='contour'?'Убрать последнюю точку':'Удалить выбранную вершину';
    remove.disabled=tool==='contour'?!vertices.length:activeVertex<0||vertices.length<=3;
    $<HTMLButtonElement>('contour-save').disabled=vertices.length<3;
  }
  function removeContourVertex() {
    if(!vertices||drag)return;
    if(tool==='contour')vertices.pop();
    else {
      if(activeVertex<0||vertices.length<=3)return;
      vertices.splice(activeVertex,1);
    }
    activeVertex=-1;
    contourPreview=null;
    updateContourControls();
    queueRender();
  }
  function setTool(next: Tool,rerender=true) {
    tool=next;
    if(next!=='contour'&&next!=='vertices'){
      if(drag?.kind==='vertex')drag=null;
      vertices=null;activeVertex=-1;contourPreview=null;
    }
    if(next!=='calibrate')calibration=null;
    if(next!=='select')view=2;
    if(rerender){renderControls();queueRender();}
  }
  function applyContour(points: Point[]) {
    const b=bounds(points);
    if(!validContour(points)||b.maxX-b.minX<100||b.maxY-b.minY<100||b.maxX-b.minX>2000||b.maxY-b.minY>2000)return false;
    Object.assign(project.room,{points:points.map(p=>[...p]),w:b.maxX-b.minX,d:b.maxY-b.minY,template:'custom',verified:false,source:project.background?'scan':'manual'});
    return true;
  }
  function commitContour() {
    if(!vertices||drag)return;
    const previous=project.room.points;
    if(tool==='vertices'&&vertices.length===previous.length&&vertices.every(([x,y],i)=>x===previous[i][0]&&y===previous[i][1])){
      setTool('select');return;
    }
    if(!applyContour(vertices)){toast('Нужны минимум три вершины, стены от 10 см без пересечений, площадь от 1 м² и габариты от 100 до 2000 см.');return;}
    setTool('select',false);change();toast('Контур сохранён');
  }
  function editSelected() {
    const entity=selectionEntity();
    if(!entity){toast('Выберите предмет или инженерную точку на плане.');return;}
    if('kind' in entity)itemDialog(entity);
    else markDialog(entity);
  }
  function changeView(next: 2 | 3) {
    if(vertices)return;
    if(next===3&&!desktopMedia.matches)return;
    setTool('select',false);view=next;renderControls();queueRender();
  }
  function selectItem(itemId: string | null) {
    selection=itemId?{type:'item',id:itemId}:null;
    queueRender();
  }
  function placeItem(item: Furniture) {
    const current=project.items.find(entry=>entry.id===item.id);
    if(!current)return;
    const candidate={...current,x:item.x,y:item.y,angle:item.angle};
    const problem=furniturePlacementProblem(project,candidate);
    if(problem){toast(problem);return;}
    Object.assign(current,candidate,{verified:false});
    change();
  }
  function openItem(itemId: string) {
    const item=project.items.find(entry=>entry.id===itemId);
    if(item)itemDialog(item);
  }
  function openTab(next: Tab,scroll=false) {
    tab=next;
    right.scrollTop=0;renderControls();
    if(scroll&&touchMedia.matches)right.closest('.right-panel')?.scrollIntoView({block:'start',behavior:'smooth'});
  }
  function applyVariants(target: Furniture[],reasons: PurchaseReason[]=[]) {
    const variants=([['walls','Вдоль стен'],['zones','Зонирование']] as const).map(([strategy,name])=>({name,...autoArrange(project,strategy,target)}));
    const existing=new Set(project.items.map(item=>item.id));
    showDialog('Варианты расстановки',
      note('Проход от '+project.minPass+' см. Сначала размещается собственная мебель.')+
      variants.map(({name,placed,blocked,total},i)=>choice('variant'+i,name,'Размещено '+placed+' из '+target.length+' · покупки '+money(total)+(blocked.length?' · проверьте замечания ниже':''))).join('')+
      variants.flatMap(v=>v.blocked.map(r=>v.name+': '+r.reason)).map(v=>note(v)).join('')+reasons.map(r=>note((kindNames[r.kind]||'Позиция')+': '+r.reason)).join('')+
      (variants.some(v=>v.blocked.length)?note('Позиции с предупреждениями сохранят прежние координаты. Новые товары без свободного места пропускаются.'):''),
    {actions:Object.fromEntries(variants.map((v,i)=>['variant'+i,()=>{
      const blocked=new Set(v.blocked.map(entry=>entry.item.id));
      project.items=v.items.filter(item=>existing.has(item.id)||!blocked.has(item.id));
      project.layers.furniture=true;dialog.close();change();toast('Применён вариант «'+v.name+'»');
    }]))});
  }
  function autoDialog() {
    if(!project.room.points.length){toast('Сначала нарисуйте контур стен.');return;}
    if(!project.items.length){toast('Сначала добавьте предметы на план.');return;}
    toast('Подбираю варианты расстановки…');
    requestAnimationFrame(()=>setTimeout(()=>applyVariants(project.items),0));
  }
  function suggestDialog() {
    if(!project.room.points.length){toast('Сначала нарисуйте контур стен.');return;}
    showDialog('Подбор мебели под бюджет',
      note('Подбор учитывает габариты, материал, способ закупки и оба лимита бюджета.')+
      Object.entries(kindNames).filter(([key])=>key!=='other').map(([key,label])=>checkbox(label,'kind-'+key,false)).join(''),
    {label:'Подобрать',save:fd=>{
      const kinds=(Object.keys(kindNames) as FurnitureKind[]).filter(key=>fd.has('kind-'+key));
      if(!kinds.length){toast('Выберите хотя бы один тип мебели.');return false;}
      if(project.items.length+kinds.length>100){toast('В проекте может быть не более 100 предметов.');return false;}
      const {additions,reasons}=suggestPurchases(project,products,kinds);
      if(!additions.length){showDialog('Подходящие позиции не найдены',reasons.map(r=>note(kindNames[r.kind]+': '+r.reason)).join(''));return false;}
      applyVariants([...project.items,...additions],reasons);
      return false;
    }});
  }
  function canvasCoords(event: PointerEvent): Point {
    const box=canvas.getBoundingClientRect();
    return [event.clientX-box.left,event.clientY-box.top];
  }
  function gridPoint(x: number,y: number): Point {
    return [Math.round(x/5)*5,Math.round(y/5)*5];
  }
  function nearestWallPoint(points: Point[], point: Point, tolerance: number) {
    let nearest: {index: number; point: Point} | null=null;
    for(const [index,[x,y]] of points.entries()){
      const [u,v]=points[(index+1)%points.length];
      const dx=u-x,dy=v-y,length=Math.hypot(dx,dy);
      if(length<20)continue;
      const t=((point[0]-x)*dx+(point[1]-y)*dy)/length**2;
      if(t*length<10||(1-t)*length<10)continue;
      const projected: Point=[x+t*dx,y+t*dy];
      const distance=Math.hypot(point[0]-projected[0],point[1]-projected[1]);
      if(distance<tolerance){nearest={index:index+1,point:projected};tolerance=distance;}
    }
    return nearest;
  }
  canvas.addEventListener('pointerdown',event=>{
    if(event.button!==0||drag)return;
    const xy=canvasCoords(event);
    if(!transform)return;
    const point=transform.room(...xy), snapped=gridPoint(...point);
    if(tool==='contour'&&vertices){
      if(vertices.length>=3&&Math.hypot(vertices[0][0]-point[0],vertices[0][1]-point[1])*transform.s<14){commitContour();return;}
      if(vertices.length>=40){toast('У контура может быть до 40 вершин.');return;}
      if(Math.max(...snapped.map(Math.abs))>4000){toast('Точка находится вне области проекта.');return;}
      const last=vertices.at(-1);
      if(last&&Math.hypot(last[0]-snapped[0],last[1]-snapped[1])<10){toast('Длина стены должна быть не меньше 10 см.');return;}
      vertices.push(snapped);contourPreview=null;updateContourControls();queueRender();return;
    }
    if(tool==='vertices'&&vertices){
      const scale=transform.s;
      let closest=16/scale;
      activeVertex=-1;
      vertices.forEach(([x,y],index)=>{
        const distance=Math.hypot(x-point[0],y-point[1]);
        if(distance<closest){closest=distance;activeVertex=index;}
      });
      if(activeVertex>=0){
        drag={kind:'vertex',index:activeVertex,transform,start:[...vertices[activeVertex]],pointerStart:point};
        canvas.setPointerCapture(event.pointerId);
      }else {
        const near=nearestWallPoint(vertices,point,12/scale);
        if(near&&vertices.length>=40)toast('У контура может быть до 40 вершин.');
        else if(near){vertices.splice(near.index,0,near.point);activeVertex=near.index;}
      }
      updateContourControls();queueRender();
      return;
    }
    if(tool==='mark'){markDialog(null,snapped);return;}
    if(tool==='calibrate'){applyCalibration(point);return;}
    selection=hitPlan(...point,project,project.layers);
    const entity=selectionEntity();
    if(entity){
      drag={kind:'entity',entity,transform,x:point[0],y:point[1],originX:entity.x,originY:entity.y,changed:false};
      canvas.setPointerCapture(event.pointerId);
    }
    queueRender();
  }, {signal});
  canvas.addEventListener('pointermove',event=>{
    const xy=canvasCoords(event);
    if(!drag) {
      if(tool==='contour'&&vertices?.length&&transform&&event.pointerType!=='touch'){
        const point=transform.room(...xy), first=vertices[0];
        contourPreview=vertices.length>=3&&Math.hypot(first[0]-point[0],first[1]-point[1])*transform.s<14?first:gridPoint(...point);
        queueRender();
      }
      if(tool==='select'&&view===2&&transform)canvas.style.cursor=hitPlan(...transform.room(...xy),project,project.layers)?'move':'default';
      return;
    }
    const [x,y]=drag.transform.room(...xy);
    if(drag.kind==='vertex'){
      const dx=x-drag.pointerStart[0],dy=y-drag.pointerStart[1];
      if(vertices)vertices[drag.index]=Math.hypot(dx,dy)*drag.transform.s<2?drag.start:gridPoint(drag.start[0]+dx,drag.start[1]+dy);
      queueRender();return;
    }
    if(Math.abs(x-drag.x)+Math.abs(y-drag.y)<2&&!drag.changed)return;
    const [nextX,nextY]=gridPoint(drag.originX+x-drag.x,drag.originY+y-drag.y);
    drag.entity.x=nextX;drag.entity.y=nextY;drag.changed=true;
    recheck();updateSummary();queueRender();
  }, {signal});
  function endDrag(cancel=false) {
    if(!drag)return;
    const current=drag;drag=null;
    if(current.kind==='vertex'){
      if(!vertices)return;
      if(cancel)vertices[current.index]=current.start;
      queueRender();
      return;
    }
    if(current.changed){
      if(cancel){current.entity.x=current.originX;current.entity.y=current.originY;}
      if(!cancel)current.entity.verified=false;
      change({save:!cancel});
    }
  }
  canvas.addEventListener('pointerup',()=>endDrag(), {signal});
  canvas.addEventListener('pointercancel',()=>endDrag(true), {signal});
  canvas.addEventListener('lostpointercapture',()=>endDrag(true), {signal});
  canvas.addEventListener('pointerleave',()=>{
    if(contourPreview){contourPreview=null;queueRender();}
  }, {signal});
  canvas.addEventListener('dblclick',e=>{if(tool==='select'&&view===2&&selectionEntity()){e.preventDefault();editSelected();}}, {signal});
  canvas.addEventListener('keydown',e=>{
    if(vertices){
      if(e.key==='Enter'){e.preventDefault();commitContour();}
      if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();removeContourVertex();}
      return;
    }
    if(tool!=='select'&&e.key==='Escape'){setTool('select');return;}
    const entity=selectionEntity();
    if(!entity)return;
    if(e.key==='Enter'){e.preventDefault();editSelected();return;}
    const moves: Record<string, Point>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    const move=moves[e.key];
    if(!move)return;
    e.preventDefault();
    const px=e.shiftKey?10:1;
    entity.x+=move[0]*px;entity.y+=move[1]*px;entity.verified=false;change();
  }, {signal});
  window.addEventListener('keydown',e=>{
    if(dialog.open||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName ?? ''))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){
      e.preventDefault();
      if(vertices){if(tool==='contour'&&!e.shiftKey)removeContourVertex();return;}
      if(e.shiftKey)restoreChange(redoStack,undoStack);
      else restoreChange(undoStack,redoStack);
      return;
    }
    if(document.activeElement===canvas)return;
    if(tool!=='select'&&e.key==='Escape')setTool('select');
  }, {signal});
  const click = (key: string,handler: (event: MouseEvent) => void) => $(key).addEventListener('click',handler, {signal});
  const onChange = <T extends HTMLInputElement | HTMLSelectElement>(key: string,handler: (input: T) => void) => {
    const input=$<T>(key);
    input.addEventListener('change',()=>handler(input), {signal});
  };
  const watch = (key: string,min: number,max: number,callback: (value: number) => void) => onChange<HTMLInputElement>(key,input=>{
    const value=input.value===''?0:Number(input.value);
    if(!Number.isFinite(value)||value<min||value>max){toast('Допустимое значение от '+min+' до '+max+'.');renderControls();return;}
    callback(value);change();
  });
  onChange('template',input=>useTemplate(input.value as RoomTemplate));
  watch('width',100,2000,n=>resizeRoom(n,Math.round(project.room.d)));
  watch('depth',100,2000,n=>resizeRoom(Math.round(project.room.w),n));
  watch('budget',0,1e8,n=>project.budget=n);
  watch('item-budget',0,1e8,n=>project.itemBudget=n);
  onChange('mode',input=>{project.mode=input.value==='simple'?'simple':'purchase';change();});
  onChange('purchase-type',input=>{if(!own(purchaseNames,input.value))return;project.purchase=input.value;change();if(project.purchase==='tender')tenderDialog();});
  click('room-edit',wallMenu);click('background',()=>{backgroundPending=null;backgroundDialog();});
  click('contour-remove',removeContourVertex);
  click('contour-cancel',()=>setTool('select'));
  click('contour-save',commitContour);
  click('account',accountDialog);
  click('demo',demoDialog);click('export',exportDialog);click('tender',tenderDialog);
  click('arrange',autoDialog);click('select-tool',()=>setTool('select'));click('point-tool',markMenu);
  click('add-tool',addDialog);click('edit-tool',editSelected);click('walls-tool',wallMenu);
  click('view2',()=>changeView(2));click('view3',()=>changeView(3));
  click('undo',()=>restoreChange(undoStack,redoStack));click('redo',()=>restoreChange(redoStack,undoStack));
  click('zoom-out',()=>{zoom=Math.max(.55,Math.round((zoom-.15)*100)/100);renderControls();queueRender();});
  click('zoom-in',()=>{zoom=Math.min(2,Math.round((zoom+.15)*100)/100);renderControls();queueRender();});
  click('zoom-reset',()=>{zoom=1;cameraReset++;renderControls();queueRender();});
  click('sheet-toggle',()=>{layerPanelClosed=!layerPanelClosed;renderControls();});
  $('layers').addEventListener('click',e=>{const key=e.target instanceof Element?e.target.closest<HTMLElement>('[data-layer]')?.dataset.layer:undefined;if(own(layers,key)){project.layers[key]=!project.layers[key];change();}}, {signal});
  $('tabs').addEventListener('click',e=>{const key=e.target instanceof Element?e.target.closest<HTMLElement>('[data-tab]')?.dataset.tab:undefined;if(key==='catalog'||key==='estimate'||key==='audit')openTab(key);}, {signal});
  right.addEventListener('click',e=>{
    const action=e.target instanceof Element?e.target.closest<HTMLElement>('[data-action]')?.dataset.action:undefined;
    if(!action)return;
    const [name,key]=action.split(':');
    const item=project.items.find(x=>x.id===key);
    const product=products.find(x=>x.id===key);
    if(name==='block'&&own(kindNames,key))itemDialog(null,true,key);
    if(name==='product'&&product)productDialog(product);
    if(name==='buy'&&product)buy(product);
    if(name==='edit'&&item)itemDialog(item);
    if(name==='replace'&&item){
      const lower=cheaperAnalogue(project,item,products);
      if(lower)showDialog('Заменить на аналог?',note(lower.name+' · '+lower.dimensions.w+' × '+lower.dimensions.d+' см · '+money(lower.price))+
        note('Экономия '+money(item.price-lower.price)+'.'),{label:'Заменить',save:()=>replaceItem(item,lower)});
      else toast('Подходящего более дешёвого аналога в каталоге нет.');
    }
    if(name==='tender')tenderDialog();
    if(name==='suggest')suggestDialog();
    if(name==='issue'){
      const issue=checks.issues[Number(key)];
      if(!issue)return;
      const markId=issue.markId,itemId=issue.itemIds[0];
      selection=itemId?{type:'item',id:itemId}:markId?{type:'mark',id:markId}:null;
      if(selection){changeView(2);canvas.focus({preventScroll:true});}
    }
    if(name==='reload-products')void loadProducts().then(()=>{if(!signal.aborted)change({save:false});});
  }, {signal});
  onChange<HTMLInputElement>('import-file',async input=>{
    const file=input.files?.[0];input.value='';
    if(!file)return;
    try {
      if(file.size>MAX_PROJECT_BYTES)throw new Error('Файл проекта должен быть не больше 35 МБ.');
      const data=normalizeProject(JSON.parse(await file.text()));
      if(signal.aborted)return;
      if(!validRoomContour(data.room))throw new Error('В загруженном проекте недопустимый контур стен.');
      showDialog('Открыть «'+data.room.name+'»?',note('Загруженный проект заменит текущий в редакторе.'),{label:'Открыть проект',save:()=>{replaceProject(data);toast('Проект импортирован');}});
    }catch(error){toast(error instanceof SyntaxError?'В файле некорректный JSON.':errorMessage(error,'Не удалось открыть проект.'));}
  });
  async function loadBackground(input: HTMLInputElement) {
    const file=input.files?.[0];input.value='';
    if(!file)return;
    const currentProject=project;
    try {
      const src=await resizeImage(file,1600);
      const img=new Image();
      await new Promise((ok,no)=>{img.onload=ok;img.onerror=no;img.src=src;});
      if(signal.aborted||project!==currentProject)return;
      backgroundPending={src,...workspaceBackgroundSize(img.naturalWidth,img.naturalHeight),opacity:.65};
      backgroundDialog();
    }catch(error){toast(errorMessage(error,'Не удалось открыть изображение.'));}
  }
  onChange('background-file',loadBackground);
  onChange('background-camera',loadBackground);
  function networkStatus() {
    $('network-status').textContent=navigator.onLine?'Проект хранится на устройстве':'Нет подключения к сети';
  }
  window.addEventListener('online',networkStatus, {signal});
  window.addEventListener('offline',networkStatus, {signal});
  desktopMedia.addEventListener('change',()=>{if(!desktopMedia.matches&&view===3)changeView(2);}, {signal});
  $('canvas-wrap').addEventListener('pointerdown',event=>{boardPointer=event.pointerId;}, {signal});
  const endBoardPointer=(event: PointerEvent)=>{if(boardPointer===event.pointerId)boardPointer=null;};
  window.addEventListener('pointerup',endBoardPointer,{signal});
  window.addEventListener('pointercancel',endBoardPointer,{signal});
  window.addEventListener('blur',()=>{boardPointer=null;},{signal});
  const observer = new ResizeObserver(queueRender);
  observer.observe($('canvas-wrap'));
  root.querySelectorAll<HTMLElement>('[data-icon]').forEach(node=>node.innerHTML=icon(node.dataset.icon ?? ''));
  async function loadProducts() {
    try {
      const response=await fetch('/data/products.json', {signal});
      if(!response.ok)throw new Error('Каталог недоступен');
      products=await response.json();productFailure=false;
    }catch{productFailure=true;}
  }
  async function initialize() {
    networkStatus();
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.getRegistration('/').then(registration=>{
        if (registration?.active?.scriptURL === new URL('/sw.js', location.href).href) {
          return registration.update();
        }
      }).catch(()=>{});
    }
    const [stored]=await Promise.allSettled([readProject(),loadProducts()]);
    if(signal.aborted)return;
    if(stored.status==='fulfilled'&&stored.value){
      try{project=normalizeProject(stored.value);}catch{toast('Последний сохранённый проект не удалось прочитать.');}
    }else if(products.length)project=makeDemo('living',products);
    if(stored.status==='rejected')$('save-status').textContent='Локальное хранилище недоступно';
    else if(stored.value)$('save-status').textContent='Сохранено на устройстве';
    committedProject=structuredClone(project);
    guestProject=structuredClone(project);
    change({save:false});
    await accountSync.connect();
    if(signal.aborted)return;
    $<HTMLButtonElement>('account').disabled=false;
  }
  void initialize();
  return () => {
    events.abort();
    observer.disconnect();
    clearTimeout(toastTimer);
    if (dialog.open) dialog.close();
  };
}
