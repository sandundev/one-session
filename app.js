const state={all:[],project:'All projects',query:'',details:new Map(),searchHits:null,searchRun:0,searchIndex:null,version:'',rendered:new Map(),openRun:0,searchTimer:null};
const $=s=>document.querySelector(s);
$('#open-browser').href=location.href;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
marked.use({renderer:{html(token){return esc(token.text)}}});
const formatDate=s=>{if(!s)return 'DATE UNKNOWN';const d=new Date(s);return Number.isNaN(+d)?'DATE UNKNOWN':new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'2-digit'}).format(d).toUpperCase()};
function renderText(text){return DOMPurify.sanitize(marked.parse(String(text??''),{breaks:true}),{FORBID_TAGS:['img','style']})}
function renderPlain(text){return esc(text)}
async function start(){try{const version=await fetch('data/version.json',{cache:'no-store'});if(!version.ok)throw Error();state.version=(await version.json()).version;const r=await fetch(`data/index.json?v=${state.version}`,{cache:'force-cache'});if(!r.ok)throw Error();state.all=await r.json();draw();route();(window.requestIdleCallback||window.setTimeout)(()=>loadSearch().catch(()=>{}))}catch{$('#count').textContent='ARCHIVE NOT IMPORTED';$('#projects').innerHTML='';$('#sessions').innerHTML='<div class="empty">No archive index found.<br><br>Run <code>python3 import_sessions.py</code> in this folder, then refresh.</div>';}}
function searchText(value){return String(value??'').toLowerCase().replace(/[`"“”]/g,'').replace(/\bsaved\b/g,'save').replace(/\s+/g,' ').trim()}
function matches(s){return state.searchHits===null||state.searchHits.has(s.id)||searchText(`${s.title} ${s.project} ${s.projectPath} ${s.worktree}`).includes(searchText(state.query))}
function visible(){return state.all.filter(s=>(state.project==='All projects'||s.project===state.project)&&(!state.query||matches(s)||(s.children||[]).some(matches)));}
function childRows(session){return (session.children||[]).filter(matches).map(ch=>`<button class="tree-child" data-open="${esc(ch.id)}"><span class="child-mark">↳</span><span>${esc(ch.title||'Side task')}</span><small>${esc(ch.agentId||'agent')}</small></button>`).join('')}
function sessionNode(s){return `<details class="tree-session" ${s.children?.length?'open':''}><summary><span class="tree-caret">›</span><button class="tree-chat" data-open="${esc(s.id)}">${esc(s.title||'Untitled session')}</button><small>${s.messageCount||0}</small></summary>${s.children?.length?`<div class="tree-children">${childRows(s)}</div>`:''}</details>`}
function draw(){const selected=visible(),projects=[...new Set(state.all.map(s=>s.project||'Unknown project'))].sort();$('#projects').innerHTML=`<button class="project ${state.project==='All projects'?'active':''}" data-project="All projects">All workspaces <small>${state.all.length}</small></button>`+projects.map(name=>{const rows=selected.filter(s=>s.project===name).sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||''));if(!rows.length)return '';const worktrees=[...new Set(rows.map(s=>s.worktree).filter(Boolean))];const main=rows.filter(s=>!s.worktree);return `<details class="tree-project" open><summary><span class="repo-icon">⌂</span><span class="repo-name">${esc(name)}</span><small>${rows.length}</small></summary><div class="tree-group">${main.map(sessionNode).join('')}${worktrees.map(w=>`<details class="tree-worktree"><summary><span class="tree-caret">›</span><span>${esc(w)}</span><small>${rows.filter(s=>s.worktree===w).length}</small></summary><div class="tree-group">${rows.filter(s=>s.worktree===w).map(sessionNode).join('')}</div></details>`).join('')}</div></details>`}).join('');$('#count').textContent=`${selected.length} CHATS`;$('#sessions').innerHTML=selected.length?[...selected].sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||'')).map(s=>`<article class="session" data-open="${esc(s.id)}"><div class="date">${formatDate(s.updatedAt)}</div><div><h2>${esc(s.title||'Untitled session')}</h2><p>${esc(s.project||'Unknown project')}${s.worktree?` · ${esc(s.worktree)}`:''} · ${s.messageCount||0} messages</p></div><span class="arrow">↗</span></article>`).join(''):'<div class="empty">No matching conversations.</div>';document.querySelectorAll('[data-project]').forEach(b=>b.onclick=()=>{state.project=b.dataset.project;draw()});document.querySelectorAll('[data-open]').forEach(b=>b.onclick=e=>{e.preventDefault();e.stopPropagation();navigate(b.dataset.open)});}
function keepRecent(cache,key,value,limit){cache.delete(key);cache.set(key,value);while(cache.size>limit)cache.delete(cache.keys().next().value);return value}
function detail(id){
  if(state.details.has(id))return keepRecent(state.details,id,state.details.get(id),4);
  const request=fetch(`data/sessions/${encodeURIComponent(id)}.json?v=${state.version}`,{cache:'force-cache'}).then(r=>{if(!r.ok)throw Error();return r.json()}).catch(error=>{if(state.details.get(id)===request)state.details.delete(id);throw error});
  return keepRecent(state.details,id,request,4);
}
function loadSearch(){
  if(!state.searchIndex)state.searchIndex=fetch(`data/search.json?v=${state.version}`,{cache:'force-cache'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(docs=>docs.map(d=>({...d,text:searchText(d.text)}))).catch(error=>{state.searchIndex=null;throw error});
  return state.searchIndex;
}
async function searchMessages(query,run){try{const docs=await loadSearch();if(run!==state.searchRun)return;const normalized=searchText(query);const hits=new Set(docs.filter(d=>d.text.includes(normalized)).map(d=>d.id));for(const d of docs)if(d.parentId&&hits.has(d.id))hits.add(d.parentId);state.searchHits=hits;draw();if(!$('#reader').classList.contains('hidden'))highlightSearch()}catch{if(run===state.searchRun)$('#count').textContent='SEARCH LOAD FAILED';}}

function close(){history.pushState(null,'',location.pathname);$('#open-browser').href=location.href;showList()}
function showList(){state.openRun++;$('#reader').classList.add('hidden');$('#sessions').classList.remove('hidden')}
function navigate(id){history.pushState(null,'',`?session=${encodeURIComponent(id)}`);$('#open-browser').href=location.href;open(id)}
function scrollToAnchor(){const id=decodeURIComponent(location.hash.slice(1));if(!id)return;const el=document.getElementById(id);if(el){for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;el.scrollIntoView({block:'start'})}}
function route(){$('#open-browser').href=location.href;const id=new URLSearchParams(location.search).get('session');if(id)open(id);else showList()}
window.addEventListener('popstate',route);window.addEventListener('hashchange',()=>{$('#open-browser').href=location.href;scrollToAnchor()});
function renderWork(work,groups){
  let html='', group=[];
  const flush=()=>{
    if(!group.length)return;
    const calls=group.filter(x=>x.kind==='tool_use');
    if(calls.length){
      const commands=calls.filter(x=>x.name==='Bash').length, reads=calls.filter(x=>x.name==='Read').length, other=calls.length-commands-reads;
      const parts=[]; if(commands)parts.push(`Ran ${commands===1?'a command':`${commands} commands`}`); if(reads)parts.push(`read ${reads===1?'a file':`${reads} files`}`); if(other)parts.push(`used ${other===1?'a tool':`${other} tools`}`);
      const failed=group.filter(x=>x.kind==='tool_result'&&x.failed).length;
      const label=(calls.length===1&&calls[0].description?calls[0].description:parts.join(', '))+(failed?` (${failed} failed)`:'');
      const key=groups.push(group)-1;
      html+=`<details class="assistant-work" data-work="${key}"><summary>${esc(label)}</summary><div class="work-list"></div></details>`;
    }
    group=[];
  };
  for(const item of work||[]){
    if(item.kind==='assistant_update'){flush();html+=`<div class="message-body progress-update">${renderText(item.content)}</div>`}
    else if(item.kind==='tool_use'){if(item.name==='mcp__ccd_turn__wrap_up'){flush();continue} if(item.description||group.some(x=>x.kind==='tool_use'&&x.description))flush();group.push(item)}
    else if(item.kind==='tool_result')group.push(item);
  }
  flush();return html;
}
function highlightSearch(){
  document.querySelectorAll('.search-match').forEach(el=>el.classList.remove('search-match'));
  const query=searchText(state.query); if(!query)return;
  const candidates=[...document.querySelectorAll('#conversation .assistant-work>summary,#conversation .progress-update,#conversation .human-message .message-content,#conversation .claude-message > .message-content > .message-body')];
  let match=candidates.find(el=>searchText(el.textContent).includes(query)); if(!match)return;
  const more=match.querySelector('.input-more');
  if(more&&!searchText(match.querySelector('.input-preview')?.textContent).includes(query))more.open=true;
  const children=[...match.querySelectorAll('p,li,td,th,h1,h2,h3,h4')].filter(el=>el.getClientRects().length&&searchText(el.textContent).includes(query));
  if(children.length)match=children.find(el=>!children.some(child=>child!==el&&el.contains(child)))||match;
  match.classList.add('search-match');match.scrollIntoView({block:'center',behavior:'smooth'});
}
function renderInput(text){
  if(text.length<=700)return `<div class="message-body">${renderText(text)}</div>`;
  return `<div class="message-body long-input"><div class="input-preview">${renderText(text.slice(0,700))}</div><details class="input-more"><summary>Show more</summary><div>${renderText(text)}</div></details></div>`;
}
function handoffButton(label, action){const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=action;return button}
function handoffDialog(id,target){
  const dialog=$('#handoff-dialog'),body=$('#handoff-body'),actions=$('#handoff-actions');
  const reset=(message)=>{body.replaceChildren();actions.replaceChildren();const p=document.createElement('p');p.textContent=message;body.append(p)};
  const close=()=>dialog.close();
  async function prepare(){
    reset('Preparing a private local handoff…');
    try{
      const response=await fetch('http://127.0.0.1:8767/handoff',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:id})});
      const result=await response.json();if(!response.ok)throw Error(result.error||'Handoff failed');
      const prompt=`Please continue my earlier conversation. Read ${result.path}/README.md and recent.md first. Ask what I want to do next; inspect the project before acting. Use targeted searches and short excerpts from transcript.json only as needed to conserve tokens.`;
      reset(`Handoff ready in ${result.path}. Open ${target} with this prompt, or copy it:`);
      const box=document.createElement('textarea');box.readOnly=true;box.value=prompt;box.setAttribute('aria-label','Handoff prompt');body.append(box);
      const feedback=document.createElement('p');feedback.setAttribute('role','status');body.append(feedback);
      if(target==='Claude Code'||target==='Codex'){const link=document.createElement('a');link.href=(target==='Codex'?'codex://new?prompt=':'claude://code/new?q=')+encodeURIComponent(prompt);link.textContent=`Open ${target}`;actions.append(link)}
      actions.append(handoffButton('Copy prompt',async()=>{try{await navigator.clipboard.writeText(prompt);feedback.textContent='Copied. Paste it into your new conversation.'}catch{box.focus();box.select();feedback.textContent='Select and copy the prompt above.'}}),handoffButton('Done',close));
    }catch(error){reset(`Could not prepare the handoff: ${error.message}. Start the local handoff companion with python3 handoff_server.py in the archive folder, then try again.`);actions.append(handoffButton('Close',close))}
  }
  if(target==='Claude Code'){
    reset('If you are using the same Claude account, is this original conversation available in Claude Code?');
    actions.append(handoffButton('Yes, continue existing chat',()=>{reset('Open the original conversation in the Claude Code sidebar and continue there. If it is not available in the current account, create a new handoff instead.');actions.append(handoffButton('Create a new handoff',prepare),handoffButton('Close',close))}),handoffButton('Create a new handoff',prepare),handoffButton('Cancel',close));
  }else{reset(`Prepare this conversation for ${target}?`);actions.append(handoffButton('Prepare handoff',prepare),handoffButton('Cancel',close))}
  dialog.showModal();
}
async function open(id){
  const run=++state.openRun;
  try{
    let cached=state.rendered.get(id);
    if(!cached){
      const s=await detail(id);if(run!==state.openRun)return;
      const groups=[];
      const html=`<button id="back" class="back">← All conversations</button><h1>${esc(s.title)}</h1><div class="reader-meta">${esc(s.projectPath||s.project)}${s.worktree?` · ${esc(s.worktree)}`:''} · last used ${formatDate(s.updatedAt)}</div>${(s.messages||[]).filter(m=>m.text||(m.role==='assistant'&&m.work?.some(w=>w.kind==='assistant_update'||w.kind==='tool_use'))).map((m,i)=>`<article id="message-${esc(m.id||i)}" class="message ${m.role==='user'?'human-message':'claude-message'}"><div class="role">${m.role==='user'?'YOU · INPUT':'CLAUDE'} <a class="permalink" href="?session=${encodeURIComponent(id)}#message-${esc(m.id||i)}" aria-label="Link to message">#</a></div><div class="message-content">${m.role==='user'?renderInput(m.text):`${renderWork(m.work,groups)}${m.text?`<div class="message-body">${renderText(m.text)}</div>`:''}`}</div></article>`).join('')}<section class="handoff-panel"><h2>Continue this conversation</h2><p>Create a short local handoff for another desktop agent.</p><div class="handoff-actions"><button type="button" data-handoff="Claude Code"><img src="assets/claude-color.svg" alt="">Continue in Claude Code</button><button type="button" data-handoff="Codex"><img src="assets/codex-color.svg" alt="">Continue in Codex</button><button type="button" data-handoff="another desktop agent">Other agent</button></div></section>`;
      cached=keepRecent(state.rendered,id,{html,groups},3);
    }else keepRecent(state.rendered,id,cached,3);
    if(run!==state.openRun)return;
    $('#conversation').innerHTML=cached.html;
    document.querySelectorAll('#conversation .assistant-work').forEach(el=>el.addEventListener('toggle',()=>{if(el.open&&!el.dataset.loaded){el.querySelector('.work-list').innerHTML=cached.groups[Number(el.dataset.work)].map(t=>`<details class="tool"><summary>${esc(t.name||t.kind)}</summary><pre>${renderPlain(t.content)}</pre></details>`).join('');el.dataset.loaded='1'}}));
    $('#sessions').classList.add('hidden');$('#reader').classList.remove('hidden');document.querySelector('.layout').appendChild($('#reader'));$('#reader').scrollTop=0;document.querySelectorAll('[data-open]').forEach(el=>el.classList.toggle('selected',el.dataset.open===id));$('#back').onclick=close;document.querySelectorAll('[data-handoff]').forEach(button=>button.onclick=()=>handoffDialog(id,button.dataset.handoff));document.querySelectorAll('#conversation .message').forEach(article=>{article.querySelectorAll('.message-body h1,.message-body h2,.message-body h3,.message-body h4').forEach((heading,i)=>{heading.id=`${article.id}-section-${i+1}`;heading.insertAdjacentHTML('beforeend',` <a class="permalink" href="?session=${encodeURIComponent(id)}#${heading.id}" aria-label="Link to section">#</a>`)});});if(location.hash)scrollToAnchor();else if(state.query)highlightSearch()
  }catch{if(run===state.openRun)$('#count').textContent='SESSION FILE MISSING'}
}
$('#search').addEventListener('input',e=>{state.query=e.target.value.trim().toLowerCase();state.searchHits=null;const run=++state.searchRun;clearTimeout(state.searchTimer);draw();if(state.query)state.searchTimer=setTimeout(()=>searchMessages(state.query,run),150);else document.querySelectorAll('.search-match').forEach(el=>el.classList.remove('search-match'))});start();
