'use strict';
globalThis.Market=(()=>{
  const cache=new Map(),requests=new Map();
  const day=86400000;
  const fmt=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  const date=value=>fmt.format(new Date(value+'T00:00:00Z'));
  const credit='<a target="_blank" rel="noopener noreferrer" href="https://www.pokeinvest.io/">Prices by PokeInvest</a>';
  const finishName={H:'Holofoil',N:'Normal',R:'Reverse holofoil'};
  const stamp=['','N','H','','R'];
  let observer,timer,serial=0;
  function ebay(c,title){
    const name=c.unnumbered?c.name+' '+c.set.year+' unnumbered':c.name+' '+decodeURIComponent(c.num)+(c.set.official?'/'+c.set.official:'')+' '+c.set.name;
    const variant=title&&!/unspecified|awaiting price/i.test(title)?' '+title.replace(/holofoil/ig,'holo'):'';
    return 'https://www.ebay.com/sch/i.html?_nkw='+encodeURIComponent('Pokemon '+name+variant+' -PSA -CGC -BGS -graded')+'&LH_Sold=1&LH_Complete=1&_sop=13';
  }
  function summarize(data,range,source,finish){
    const start=Date.parse(new Date(data.asOf).toISOString().slice(0,10))-(range-1)*day;
    const valid=r=>(source==='Both'||r.source===source)&&(!finish||finish===r.f)&&Date.parse(r.date)>=start;
    const days=new Map();
    let sum=0,n=0;
    for(const row of data.days.filter(valid)){
      const item=days.get(row.date)||{date:row.date,n:0,total:0,min:row.min,max:row.max};
      item.n+=row.n;item.total+=row.total;
      item.min=Math.min(item.min,row.min);item.max=Math.max(item.max,row.max);
      days.set(item.date,item);
      sum+=row.total;n+=row.n;
    }
    const points=[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(p=>({...p,avg:p.total/p.n}));
    return {points,n,avg:n?sum/n:null,latest:data.latest.filter(valid).slice(0,5)};
  }
  function chart(target,points){
    if(!points.length)return;
    const start=Date.parse(points[0].date),span=Date.parse(points.at(-1).date)-start;
    const values=points.map(p=>p.avg);
    const min=Math.min(...values),max=Math.max(...values);
    const pad=Math.max((max-min)*.12,.01,max*.01);
    const lo=Math.max(0,min-pad),hi=max+pad;
    const x=p=>span?8+274*(Date.parse(p.date)-start)/span:145;
    const y=v=>12+99*(hi-v)/(hi-lo);
    const pts=points.map(p=>x(p).toFixed(1)+','+y(p.avg).toFixed(1));
    const guides=[hi,(hi+lo)/2,lo].map(v=>'<line x1="8" x2="282" y1="'+y(v)+'" y2="'+y(v)+'" stroke="#344058" stroke-dasharray="3 4"/><text x="354" y="'+(y(v)+4)+'" text-anchor="end">'+money(v)+'</text>').join('');
    const fill=points.length>1?'<polygon fill="url(#market-fade)" points="8,111 '+pts.join(' ')+' 282,111"/><polyline points="'+pts.join(' ')+'" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>':'';
    target.innerHTML='<svg viewBox="0 0 360 140" aria-hidden="true"><defs><linearGradient id="market-fade" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>'+
      guides+fill+'<line data-guide stroke="currentColor" stroke-dasharray="3 4" y1="9" y2="114"/><circle data-cursor r="5" fill="currentColor" stroke="#111b2b" stroke-width="2"/>'+
      '<text x="8" y="134">'+date(points[0].date)+'</text>'+(span?'<text x="282" text-anchor="end" y="134">'+date(points.at(-1).date)+'</text>':'')+'</svg><output></output>';
    const cursor=target.querySelector('[data-cursor]'),guide=target.querySelector('[data-guide]');
    const show=i=>{
      const p=points[i];
      target.setAttribute('aria-valuenow',i);
      cursor.setAttribute('cx',x(p));cursor.setAttribute('cy',y(p.avg));
      guide.setAttribute('x1',x(p));guide.setAttribute('x2',x(p));
      const message=date(p.date)+' · '+money(p.avg)+' avg · '+count(p.n,'sale');
      target.querySelector('output').textContent=message;
      target.setAttribute('aria-valuetext',message);
    };
    target.setAttribute('aria-valuemax',points.length-1);
    const select=e=>{
      const r=target.getBoundingClientRect(),at=(e.clientX-r.left)/r.width*360;
      let i=0;
      for(let j=1;j<points.length;j++)if(Math.abs(at-x(points[j]))<Math.abs(at-x(points[i])))i=j;
      show(i);
    };
    target.onpointerdown=select;
    target.onpointermove=e=>{if(e.buttons||e.pointerType==='mouse')select(e);};
    target.onkeydown=e=>{
      if(['ArrowRight','ArrowLeft'].includes(e.key)){
        e.stopPropagation();e.preventDefault();
        show(Math.max(0,Math.min(points.length-1,+target.getAttribute('aria-valuenow')+(e.key==='ArrowRight'?1:-1))));
      }
    };
    show(points.length-1);
  }
  function display(el,data,ctx,finish){
    const source=ctx.sourceMarket||'Both',range=ctx.range||90;
    const {points,n,avg,latest}=summarize(data,range,source,ctx.onlyFinish?finish:'');
    const move=points.length>1&&points[0].avg?(points.at(-1).avg/points[0].avg-1)*100:null;
    const tabs=(values,current,name)=>'<div class="market-tabs">'+values.map(v=>'<button data-market="'+name+'" data-value="'+v+'" aria-pressed="'+(v===current)+'">'+(typeof v==='number'?v+'D':v)+'</button>').join('')+'</div>';
    const hasFinish=finish&&data.days.some(r=>r.f===finish);
    const list=latest.map(r=>{
      const label='<span>'+date(r.date)+' · '+r.source+(r.f?' · '+finishName[r.f]:'')+'</span><b>'+money(r.cents)+'</b>';
      return r.url?.startsWith('https://www.ebay.com/itm/')?'<a class="sale" rel="noopener noreferrer" target="_blank" href="'+esc(r.url)+'">'+label+'</a>':'<div class="sale">'+label+'</div>';
    }).join('');
    el.innerHTML='<div class="row"><h3>Recent sales</h3>'+tabs([7,30,90,180],range,'range')+'</div>'+
      '<div class="source-row">'+tabs(['Both','TCGplayer','eBay'],source,'sourceMarket')+
      (hasFinish?'<button class="finish-filter" aria-pressed="'+!!ctx.onlyFinish+'" data-market="onlyFinish">'+(ctx.onlyFinish?finishName[finish]:'All finishes')+' '+icon('ChevronDown',13)+'</button>':'')+'</div>'+
      '<small>Ungraded · All conditions · '+(ctx.onlyFinish?finishName[finish]+' only':
        (ctx.shared?'Shared listing · ':'')+'All reported finishes')+'</small>'+
      (n?'<div class="sale-stats"><strong>'+money(avg)+'</strong><small>avg · '+count(n,'sale')+'</small>'+
        (move!=null?'<b class="'+(move<0?'down':'')+'">'+(move>=0?'+':'')+move.toFixed(1)+'%</b>':'')+'</div>'+
        '<div class="plot" role="slider" tabindex="0" aria-label="Daily average sale price" aria-valuemin="0"></div>'+
        (list?'<details class="sales-list"><summary>Latest transactions</summary>'+list+'</details>':''):
        '<p class="note">No matching sales in this range. Try another source or a longer period.</p>')+
      '<small class="market-credit">'+(data.stale?'Cached · ':'')+date(new Date(data.asOf).toISOString().slice(0,10))+' · '+credit+'</small><small class="market-credit">Up to 500 recent sales per product</small>';
    el.classList.toggle('negative',move<0);
    chart(el.querySelector('.plot'),points);
    el.onclick=e=>{
      const b=e.target.closest('[data-market]');
      if(!b)return;
      const prop=b.dataset.market;
      ctx[prop]=prop==='range'?Number(b.dataset.value):prop==='onlyFinish'?!ctx[prop]:b.dataset.value;
      display(el,data,ctx,finish);
    };
  }
  function stop(){
    serial++;
    observer?.disconnect();clearTimeout(timer);
  }
  function mount(ctx,product,key,title,shared=false,ambiguous=false){
    stop();
    const el=document.querySelector('#market');
    if(!el)return;
    const ticket=serial;
    const finish=ambiguous?'':stamp[Binder.kind({variant:key,title})];
    const hint=msg=>{el.innerHTML='<h3>Recent sales</h3><p class="note">'+msg+'</p>';};
    if(!product){
      hint(ctx.loading?'Checking product…':'No linked TCGplayer product for this variant. Check completed listings on eBay.');
      return;
    }
    if(ctx.marketKey!==key||ctx.shared!==shared||ctx.ambiguous!==ambiguous){
      ctx.ambiguous=ambiguous;
      ctx.marketKey=key;ctx.shared=shared;ctx.onlyFinish=!!(shared&&finish);
    }
    const saved=cache.get(product);
    const render=data=>{
      if(ticket!==serial||ctx!==overlay||!el.isConnected)return;
      if(shared&&ctx.onlyFinish&&!data.days.some(r=>r.f===finish))ctx.onlyFinish=false;
      display(el,data,ctx,finish);
      const ebayAvg=summarize(data,90,'eBay',shared?finish:'');
      const tag=$('#ebay-value');
      if(tag&&ebayAvg.n&&(!shared||finish)){
        tag.textContent=money(ebayAvg.avg)+' avg';
        tag.closest('a').title=shared?'90-day ungraded average for this finish.':'90-day ungraded average for this product.';
      }
    };
    if(saved&&Date.now()-saved.loaded<3600000){render(saved.data);return;}
    const load=async()=>{
      if(ctx!==overlay||ticket!==serial||!el.isConnected)return;
      hint('Loading completed sales…');
      try{
        if(!requests.has(product))requests.set(product,Account.sales(product).then(data=>{
          if(data.product!==product||!Array.isArray(data.days)||!Array.isArray(data.latest))throw Error();
          cache.set(product,{loaded:Date.now(),data});
          if(cache.size>80)cache.delete(cache.keys().next().value);
          return data;
        }).finally(()=>requests.delete(product)));
        render(await requests.get(product));
      }catch(e){
        if(ticket!==serial||!el.isConnected)return;
        hint(e.kind==='sales_limit'?'Sales feed limit reached. Check eBay sold listings above.':'Sales are temporarily unavailable.');
        el.insertAdjacentHTML('beforeend','<button class="link" data-reload>Retry sales</button>');
        el.querySelector('[data-reload]').onclick=load;
      }
    };
    hint('Sales history loads when visible.');
    const schedule=()=>{timer=setTimeout(load,650);};
    if(typeof IntersectionObserver==='undefined')schedule();
    else{
      observer=new IntersectionObserver(entries=>{
        if(ticket===serial&&entries.some(e=>e.isIntersecting)){observer.disconnect();schedule();}
      });
      observer.observe(el);
    }
  }
  return {mount,stop,ebay,summarize};
})();
