(function(){
var P={
check:'<path d="M20 6 9 17l-5-5"/>',
x:'<path d="M18 6 6 18M6 6l12 12"/>',
info:'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
'circle-check':'<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
'circle-x':'<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
alert:'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01"/>',
down:'<path d="m6 9 6 6 6-6"/>',
ext:'<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
play:'<path d="M6 3l14 9-14 9z"/>',
pause:'<path d="M14 4h4v16h-4zM6 4h4v16H6z"/>',
plus:'<path d="M5 12h14M12 5v14"/>',
trash:'<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
bluetooth:'<path d="m7 7 10 10-5 5V2l5 5L7 17"/>',
radio:'<circle cx="12" cy="12" r="2"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14M7.76 16.24a6 6 0 0 1 0-8.48M16.24 7.76a6 6 0 0 1 0 8.48M19.07 4.93a10 10 0 0 1 0 14.14"/>',
speaker:'<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><path d="M12 6h.01"/>',
search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
volume:'<path d="M11 5 6 9H2v6h4l5 4zM15.54 8.46a5 5 0 0 1 0 7.07"/>',
refresh:'<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5"/>',
wifi:'<path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01"/>',
save:'<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8"/>'
};
function svg(n,s){return '<svg xmlns="http://www.w3.org/2000/svg" width="'+s+'" height="'+s+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(P[n]||'')+'</svg>';}
function icons(r){(r||document).querySelectorAll('i[data-icon]').forEach(function(i){var t=document.createElement('span');t.innerHTML=svg(i.dataset.icon,+i.dataset.s||18);i.replaceWith(t.firstChild);});}
icons();
function $(s,r){return (r||document).querySelector(s)}
function $$(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))}

/* live token values and contrast */
var rs0=getComputedStyle(document.documentElement);
function lum(h){var m=h.replace('#','');if(m.length===3)m=m.replace(/./g,'$&$&');var c=[0,2,4].map(function(i){var v=parseInt(m.substr(i,2),16)/255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]}
function ratio(a,b){var x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)}
$$('[data-var]').forEach(function(el){
 var v=rs0.getPropertyValue(el.dataset.var).trim();var o=$('.sw-val',el);if(o)o.textContent=v;
 var bg=el.dataset.on?rs0.getPropertyValue(el.dataset.on).trim():'';
 var r=$('.sw-ratio',el);
 if(r&&/^#/.test(v)&&/^#/.test(bg)){var q=ratio(v,bg);r.textContent=q.toFixed(2)+' : 1 · '+(q>=4.5?'AA':q>=3?'AA groß/UI':'zu niedrig');}
});

function selTab(tab){
 var list=tab.parentElement;
 $$('[role=tab]',list).forEach(function(t){var on=t===tab;t.setAttribute('aria-selected',on?'true':'false');t.tabIndex=on?0:-1;var p=document.getElementById(t.getAttribute('aria-controls'));if(p)p.hidden=!on;});
}

document.addEventListener('click',function(e){
 var T=e.target;
 var chip=T.closest('.ui-chip');
 if(chip&&!chip.disabled){
  var g=chip.closest('.ui-chips');
  if(g&&g.dataset.mode==='single'){$$('.ui-chip',g).forEach(function(c){c.setAttribute('aria-pressed','false')});chip.setAttribute('aria-pressed','true');}
  else chip.setAttribute('aria-pressed',chip.getAttribute('aria-pressed')==='true'?'false':'true');
  if(g&&g.dataset.echo){var out=document.getElementById(g.dataset.echo);if(out){var on=$$('.ui-chip[aria-pressed="true"]',g).map(function(c){return c.textContent.trim()});out.textContent=on.length?on.join(' + '):'keine Auswahl';}}
 }
 var op=T.closest('[data-open]');
 if(op){var d=document.getElementById(op.dataset.open);if(d&&d.showModal){d.showModal();document.body.classList.add('dlg-scroll-lock');var af=$('[data-autofocus]',d);if(af)af.focus();}}
 var cl=T.closest('[data-close]');
 if(cl){var dd=cl.closest('dialog');if(dd)dd.close();if(cl.dataset.then){var el=document.getElementById(cl.dataset.then);if(el)el.hidden=false;}}
 if(T.classList&&T.classList.contains('dlg-overlay')){var d2=T.closest('dialog');if(d2)d2.close();}
 var ac=T.closest('.ui-alert-close');
 if(ac){var box=ac.closest('.wz-status');if(box)box.hidden=true;}
 if(T.closest('[data-restore]')){$$('[data-closable]').forEach(function(b){b.hidden=false});}
 var ld=T.closest('[data-loading]');
 if(ld&&ld.getAttribute('aria-busy')!=='true'){
  var html=ld.innerHTML;ld.setAttribute('aria-busy','true');
  ld.innerHTML='<span class="spinner-small" aria-hidden="true"></span><span>'+(ld.dataset.busy||'Speichern …')+'</span>';
  setTimeout(function(){ld.removeAttribute('aria-busy');ld.innerHTML=html;icons(ld);var o=document.getElementById(ld.dataset.done);if(o)o.hidden=false;},1700);
 }
 var ps=T.closest('[data-progress-start]');
 if(ps){
  var bar=document.getElementById(ps.dataset.progressStart);var host=bar.parentElement;var out2=document.getElementById(ps.dataset.out);var v=0;
  clearInterval(bar._t);bar.style.width='0%';
  bar._t=setInterval(function(){v=Math.min(100,v+4+Math.random()*6);bar.style.width=v+'%';host.setAttribute('aria-valuenow',String(Math.round(v)));if(out2)out2.textContent=Math.round(v)+' %';if(v>=100){clearInterval(bar._t);if(out2)out2.textContent='Fertig';}},180);
 }
 var sk=T.closest('[data-skel-toggle]');
 if(sk){var sc=document.getElementById(sk.dataset.skelToggle);var a=$('.skel-a',sc),b=$('.skel-b',sc);var showB=!a.hidden;a.hidden=showB;b.hidden=!showB;sk.textContent=showB?'Ladezustand zeigen':'Geladen zeigen';}
 var pl=T.closest('[data-play]');
 if(pl){
  var card=pl.closest('.spk');var wasOn=pl.getAttribute('aria-pressed')==='true';
  pl.setAttribute('aria-pressed',wasOn?'false':'true');pl.innerHTML=svg(wasOn?'play':'pause',20);
  pl.setAttribute('aria-label',(wasOn?'Wiedergabe starten: ':'Pause: ')+card.dataset.name);
  var st=$('.spk-state',card);st.className='ui-badge ui-badge--small spk-state'+(wasOn?'':' ui-badge--success');st.textContent=wasOn?'Bereit':'Spielt';
 }
 var tab=T.closest('[role=tab]');
 if(tab)selTab(tab);
 var gb=T.closest('[data-gate-btn]');
 if(gb&&!gb.disabled){var o2=document.getElementById(gb.dataset.gateBtn);if(o2)o2.hidden=false;}
});

document.addEventListener('keydown',function(e){
 var tab=e.target.closest&&e.target.closest('[role=tab]');
 if(tab&&['ArrowRight','ArrowLeft','Home','End'].indexOf(e.key)>-1){
  var all=$$('[role=tab]',tab.parentElement);var i=all.indexOf(tab);
  i=e.key==='ArrowRight'?(i+1)%all.length:e.key==='ArrowLeft'?(i-1+all.length)%all.length:e.key==='Home'?0:all.length-1;
  all[i].focus();selTab(all[i]);e.preventDefault();
 }
});

$$('dialog').forEach(function(d){d.addEventListener('close',function(){if(!$('dialog[open]'))document.body.classList.remove('dlg-scroll-lock');});});

function gateUpdate(gr){
 var btn=document.getElementById(gr.dataset.gate);var all=$$('input[type=checkbox]',gr);
 btn.disabled=!all.every(function(c){return c.checked});
 var cnt=document.getElementById(gr.dataset.count);
 if(cnt)cnt.textContent=all.filter(function(c){return c.checked}).length+' von '+all.length+' erledigt';
}
$$('[data-gate]').forEach(gateUpdate);

document.addEventListener('input',function(e){
 var t=e.target;
 if(t.classList.contains('ui-slider-input')){var v=$('.ui-slider-value',t.closest('.ui-slider'));if(v)v.textContent=t.value+(t.dataset.unit||'');}
 if(t.dataset&&t.dataset.validate==='ip'){
  var re=/^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/;
  var ok=!t.value||re.test(t.value);var er=$('.ui-field-error',t.closest('.ui-field'));
  if(ok){t.removeAttribute('aria-invalid');if(er)er.hidden=true;}else{t.setAttribute('aria-invalid','true');if(er)er.hidden=false;}
 }
 var gr=t.closest&&t.closest('[data-gate]');if(gr)gateUpdate(gr);
});
document.addEventListener('change',function(e){
 var t=e.target;
 if(t.dataset&&t.dataset.echo){var o=document.getElementById(t.dataset.echo);if(o)o.textContent=t.type==='radio'?t.dataset.label:(t.checked?'an':'aus');}
 var gr=t.closest&&t.closest('[data-gate]');if(gr)gateUpdate(gr);
});
document.addEventListener('submit',function(e){e.preventDefault();});
})();
