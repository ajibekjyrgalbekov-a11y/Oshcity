(async function(){
  'use strict';
  const $=id=>document.getElementById(id),fmt=n=>Math.round(n).toLocaleString('ru-RU');
  let data,visible=[],limit=24,selectedFlat=new URLSearchParams(location.search).get('flat');
  const ids=['project','sector','block','rooms','year','mode','down','budget','sort'];
  function plural(n){const a=n%10,b=n%100;return (a===1&&b!==11?'квартира':a>=2&&a<=4&&(b<12||b>14)?'квартиры':'квартир');}
  function floorValue(){return FloorFilter.normalize($('floorFrom').value,$('floorTo').value);}
  function setFloor(from,to){const span=FloorFilter.normalize(from,to);$('floorFrom').value=span.from;$('floorTo').value=span.to;}
  // Список этажей считается по квартирам, которые уже прошли остальные фильтры.
  // Если у комплекса нет этажей, блок прячется, а квартиры остаются в «Все этажи».
  function paintFloors(pool){
    const picked=floorValue();
    let choices=FloorFilter.choices(pool);
    const box=$('floorFilter');
    if(!choices.length){box.hidden=true;return false;}
    for(const raw of [picked.from,picked.to]){
      const n=+raw;
      if(raw&&Number.isInteger(n)&&n>0&&!choices.some(c=>c.floor===n)) choices.push({floor:n,count:0});
    }
    choices.sort((a,b)=>a.floor-b.floor);
    box.hidden=false;
    const range=FloorFilter.useRange(choices,picked.from,picked.to);
    $('floorChips').hidden=range;$('floorRange').hidden=!range;
    if(range){
      const sig=choices.map(c=>c.floor+':'+c.count).join(',');
      if($('floorRange').dataset.sig!==sig){
        const opts='<option value="">любой</option>'+choices.map(c=>`<option value="${c.floor}">${c.floor} · ${c.count} кв.</option>`).join('');
        $('floorFromUi').innerHTML=opts;$('floorToUi').innerHTML=opts;$('floorRange').dataset.sig=sig;
      }
      const fromOk=choices.some(c=>String(c.floor)===picked.from),toOk=choices.some(c=>String(c.floor)===picked.to);
      $('floorFromUi').value=fromOk?picked.from:'';$('floorToUi').value=toOk?picked.to:'';
      $('floorHint').textContent=FloorFilter.caption(picked.from,picked.to)||'Укажите один этаж в обоих полях или промежуток «от» и «до».';
    }else{
      const all=!picked.from&&!picked.to;
      $('floorChips').replaceChildren();
      const allBtn=document.createElement('button');
      allBtn.type='button';allBtn.className='floor-chip'+(all?' on':'');allBtn.dataset.floor='';
      allBtn.setAttribute('aria-pressed',String(all));allBtn.textContent='Все этажи';
      const allCount=document.createElement('small');allCount.textContent='· '+pool.length+' кв.';allBtn.append(allCount);
      $('floorChips').append(allBtn);
      for(const c of choices){
        const on=picked.from===String(c.floor)&&picked.to===String(c.floor);
        const btn=document.createElement('button');
        btn.type='button';btn.className='floor-chip'+(on?' on':'');btn.dataset.floor=String(c.floor);
        btn.setAttribute('aria-pressed',String(on));
        btn.setAttribute('aria-label',`${c.floor} этаж, ${c.count} ${plural(c.count)}`);
        btn.append(document.createTextNode(String(c.floor)));
        const count=document.createElement('small');count.textContent='· '+c.count+' кв.';btn.append(count);
        $('floorChips').append(btn);
      }
      $('floorHint').textContent='';
      const on=$('floorChips').querySelector('.on'),view=$('floorChips');
      if(on){const viewRect=view.getBoundingClientRect(),rect=on.getBoundingClientRect();if(rect.left<viewRect.left-1||rect.right>viewRect.right+1) view.scrollLeft+=rect.left-viewRect.left-8;}
    }
    return true;
  }
  function syncUrl(applyFloor){
    const url=new URL(location.href);
    const project=$('project').value;
    if(project) url.searchParams.set('project',project); else url.searchParams.delete('project');
    const rooms=$('rooms').value; if(rooms) url.searchParams.set('rooms',rooms); else url.searchParams.delete('rooms');
    const sector=$('sector').value; if(sector) url.searchParams.set('sector',sector); else url.searchParams.delete('sector');
    const floor=applyFloor?FloorFilter.format($('floorFrom').value,$('floorTo').value):'';
    if(floor) url.searchParams.set('floor',floor); else url.searchParams.delete('floor');
    if(selectedFlat) url.searchParams.set('flat',selectedFlat); else url.searchParams.delete('flat');
    const next=url.pathname+url.search+url.hash,cur=location.pathname+location.search+location.hash;
    if(next!==cur) history.replaceState(null,'',url);
  }
  function openProject(id){
    $('filters').reset();$('project').value=id;selectedFlat=null;limit=24;render();
    $('projectTitle').focus();
  }
  function render(){
    const v=Object.fromEntries(ids.map(id=>[id,$(id).value]));
    const chosen=!!data.projects[v.project];
    document.querySelector('.intro').hidden=chosen;
    $('selection').hidden=!chosen;$('projects').hidden=chosen;$('chooserStatus').hidden=true;
    if(!chosen){$('results').replaceChildren();$('more').hidden=true;$('floorFilter').hidden=true;syncUrl(false);return;}
    $('projectTitle').textContent=data.projects[v.project].name;
    $('sector').closest('label').hidden=!data.projects[v.project].sectors;
    const base=data.apartments.filter(a=>(!v.project||a.project===v.project)&&(!v.sector||+a.sector===+v.sector)&&(!v.block||a.b===v.block.trim())&&(!v.rooms||a.r===+v.rooms)).map(a=>({a,t:data.projects[a.project],q:ProjectCalc.quote(a,data.projects[a.project],v.down,v.mode)})).filter(x=>(!v.year||(x.q?.year||x.t.sectors?.[x.a.sector]?.handoverYear||x.t.handoverYear)===+v.year)&&(!v.budget||x.q&&!x.q.cash&&x.q.monthly<=+v.budget)&&(v.mode!=='installment'||!x.q?.cash)&&(v.mode!=='cash'||x.q?.cash));
    const applyFloor=paintFloors(base.map(x=>x.a));
    const fl=floorValue();
    visible=(applyFloor?base.filter(x=>FloorFilter.matches(x.a,fl.from,fl.to)):base);
    const floorKey=x=>FloorFilter.floorOf(x.a);
    const key=x=>v.sort==='floor'?(floorKey(x)??Infinity):v.sort==='floorDesc'?-(floorKey(x)??-Infinity):v.sort==='area'?x.a.a:!x.q?Infinity:v.sort==='price'?x.q.total:v.sort==='year'?x.q.year:x.q.cash?1e12+x.q.total:x.q.monthly;
    visible.sort((a,b)=>{
      const pin=(b.a.id===selectedFlat)-(a.a.id===selectedFlat); if(pin) return pin;
      const byKey=key(a)-key(b); if(byKey) return byKey;
      const byFloor=(floorKey(a)??Infinity)-(floorKey(b)??Infinity); if(byFloor) return byFloor;
      return (a.a.p-b.a.p)||(a.a.n-b.a.n);
    });
    $('status').textContent=visible.length?'Доступные варианты по выбранным условиям':'По выбранным условиям вариантов нет. Попробуйте изменить фильтры.';
    if(v.project&&!data.apartments.some(a=>a.project===v.project))$('status').textContent='В базе пока нет подтверждённых свободных 1–2–3-комнатных квартир этого комплекса. Снятые с продажи варианты не показываются.';
    $('results').replaceChildren();
    visible.slice(0,limit).forEach(({a,t,q})=>{
      const card=document.createElement('article');card.className='flat';if(a.id===selectedFlat)card.style.outline='3px solid #358264';
      const where=`${t.name}${a.sector?' · сектор '+a.sector:''} · блок ${a.b}`;
      const detail=FloorFilter.floorOf(a)?`Подъезд ${a.p} · этаж ${a.f} · кв. ${a.n}`:`Подъезд ${a.p} · кв. ${a.n}`;
      const year=q?.year||t.sectors?.[a.sector]?.handoverYear||t.handoverYear;
      card.innerHTML='<div class="tag"></div><h2></h2><p class="muted"></p><div class="price"></div><dl></dl><div class="actions"><a target="_blank" rel="noopener">WhatsApp</a><button type="button">Копировать</button></div>';
      card.querySelector('.tag').textContent=where;card.querySelector('h2').textContent=`${a.r}-комнатная · ${a.a} м²`;card.querySelector('.muted').textContent=detail;
      card.querySelector('.price').textContent=!q?'Условия уточняются':q.cash?`${fmt(q.total)} сом`:`${fmt(q.monthly)} сом/мес`;
      const pairs=q?[['Цена за м²',fmt(q.ppm)+' сом'],['Стоимость',fmt(q.total)+' сом'],['Первый взнос',fmt(q.down)+' сом'],['Оплата',q.cash?'Наличные':q.months+' месяцев'],['Сдача',year+' год']]:[['Сдача',year+' год']];
      for(const [label,value] of pairs){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;card.querySelector('dl').append(dt,dd);}
      const link=new URL('catalog.html',location.href);link.searchParams.set('flat',a.id);
      if(q){link.searchParams.set('down',q.down);link.searchParams.set('mode',q.cash?'cash':'installment');}
      const text=`${where}\n${a.r}-комнатная, ${a.a} м²\n${detail}\nСдача: ${year} г.\n`+(q?`Цена: ${fmt(q.total)} сом. ${q.cash?'Наличные':`Взнос: ${fmt(q.down)} сом. Рассрочка ${q.months} мес., ${fmt(q.monthly)} сом/мес., последний платёж ${fmt(q.last)} сом.`}`:'Условия оплаты уточняются у Ажибека.')+`\n${link}`;
      card.querySelector('a').href='https://wa.me/?text='+encodeURIComponent(text);
      card.querySelector('button').onclick=async e=>{try{await navigator.clipboard.writeText(text);e.target.textContent='Скопировано';}catch{e.target.textContent='Откройте WhatsApp';}};
      $('results').append(card);
    });
    $('more').hidden=visible.length<=limit;
    syncUrl(applyFloor);
  }
  try{
    const response=await fetch('data/projects.json',{cache:'no-store'});if(!response.ok)throw Error();data=await response.json();
    for(const [id,t]of Object.entries(data.projects)){
      const option=document.createElement('option');option.value=id;option.textContent=t.name;$('project').append(option);
      const b=document.createElement('button');b.type='button';b.className='project';
      const strong=document.createElement('strong');strong.textContent=t.name;const span=document.createElement('span');span.textContent=!data.apartments.some(a=>a.project===id)?'Свободные квартиры пока не подтверждены':t.sectors?'Сдача 2028 / 2030 · рассрочка 60 мес.':`Сдача ${t.handoverYear} · рассрочка ${t.months} мес.`;b.append(strong,span);b.onclick=()=>openProject(id);$('projects').append(b);
    }
    const params=new URLSearchParams(location.search);
    const parsed=FloorFilter.parse(params.get('floor'));
    setFloor(parsed.from,parsed.to);
    const flat=params.get('flat');
    if(flat){const a=data.apartments.find(a=>a.id===flat);if(a){$('project').value=a.project;$('block').value=a.b;$('rooms').value=a.r;const link=new URLSearchParams(location.search);$('mode').value=['cash','installment'].includes(link.get('mode'))?link.get('mode'):'any';$('down').value=Math.max(0,Number(link.get('down'))||0)||'';}else $('updated').textContent='Квартира из ссылки больше не доступна. Выберите другой вариант. ';}
    else if(params.get('project')&&data.projects[params.get('project')]){
      $('project').value=params.get('project');
      if(['1','2','3'].includes(params.get('rooms')))$('rooms').value=params.get('rooms');
      if(['1','2','3','4'].includes(params.get('sector')))$('sector').value=params.get('sector');
    }
    $('updated').textContent+=`Обновлено: ${data.updated} · время Кыргызстана. Курс: 88 сом за доллар.`;
    $('filters').oninput=e=>{
      if(e.target&&(e.target.id==='floorFromUi'||e.target.id==='floorToUi')) setFloor($('floorFromUi').value,$('floorToUi').value);
      selectedFlat=null;limit=24;render();
    };
    $('filters').onchange=$('filters').oninput;$('filters').onsubmit=e=>e.preventDefault();
    $('filters').onreset=e=>{e.preventDefault();for(const id of ids.filter(id=>id!=='project')){const el=$(id);el.value=id==='mode'?'any':id==='sort'?'price':'';}setFloor('','');$('floorRange').dataset.sig='';selectedFlat=null;limit=24;render();};
    $('floorChips').addEventListener('click',e=>{const btn=e.target.closest('[data-floor]');if(!btn)return;setFloor(btn.dataset.floor,btn.dataset.floor);selectedFlat=null;limit=24;render();});
    $('floorAll').addEventListener('click',()=>{setFloor('','');selectedFlat=null;limit=24;render();});
    $('changeProject').onclick=()=>{$('filters').reset();$('project').value='';selectedFlat=null;render();$('projects').querySelector('button')?.focus();};
    $('more').onclick=()=>{limit+=24;render();};render();
  }catch{$('chooserStatus').hidden=false;$('chooserStatus').textContent='Не удалось загрузить квартиры Бишкека. Обновите страницу позже или свяжитесь с Ажибеком: +996 508 890 202.';}
})();
