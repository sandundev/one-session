if (navigator.userAgent.includes('OneSessionDesktop')) document.getElementById('open-browser').hidden=false;
const state={all:[],account:'all',workspace:'all',targets:[],workspaceLabels:{},project:'All projects',query:'',details:new Map(),searchHits:null,searchRun:0,searchIndex:null,version:'',rendered:new Map(),openRun:0,searchTimer:null};
const $=s=>document.querySelector(s);
$('#open-browser').href=location.href;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
marked.use({renderer:{html(token){return esc(token.text)}}});
const formatDate=s=>{if(!s)return 'DATE UNKNOWN';const d=new Date(s);return Number.isNaN(+d)?'DATE UNKNOWN':new Intl.DateTimeFormat(undefined,{year:'numeric',month:'short',day:'2-digit'}).format(d).toUpperCase()};
function renderText(text){return DOMPurify.sanitize(marked.parse(String(text??''),{breaks:true}),{FORBID_TAGS:['img','style']})}
function renderPlain(text){return esc(text)}
async function start(attempt=0){
  try{
    const version=await fetch('data/version.json',{cache:'no-store'});if(!version.ok)throw Error('Archive version unavailable');
    const archiveVersion=(await version.json()).version;
    const response=await fetch(`data/index.json?v=${encodeURIComponent(archiveVersion)}`,{cache:'no-store'});if(!response.ok)throw Error('Archive index unavailable');
    const sessions=await response.json();if(!Array.isArray(sessions))throw Error('Archive index invalid');
    state.version=archiveVersion;state.all=sessions;await loadAccounts();draw();await route();
    (window.requestIdleCallback||window.setTimeout)(()=>loadSearch().catch(()=>{}));
    return true;
  }catch(error){
    console.error('Unable to load archive:',error);
    if(attempt<3){$('#count').textContent='LOADING CHATS';$('#sessions').innerHTML='<div class="empty">Preparing your conversations…</div>';setTimeout(()=>start(attempt+1),1500);return false}
    $('#count').textContent='UNABLE TO LOAD';$('#projects').replaceChildren();
    $('#sessions').innerHTML='<div class="empty">Couldn’t load your conversations. Make sure One Session is running, then try again.<br><br><button type="button" id="retry-archive">Try again</button></div>';
    async function retryArchive(){
      const button=$('#retry-archive');button.disabled=true;button.textContent='Preparing conversations…';
      try{
        await rebuildArchive();
      }catch(error){$('#sessions').innerHTML='<div class="empty"><span id="archive-error"></span><br><br><button type="button" id="retry-archive">Try again</button></div>';$('#archive-error').textContent=error.message||'Could not reach One Session. Restart the app and try again.';$('#retry-archive').onclick=retryArchive}
    }
    $('#retry-archive').onclick=retryArchive;
    return false;
  }
}
async function rebuildArchive(){
  const response=await fetch('/archive-refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Could not refresh the archive.');
  const draft=$('#chat-draft').value;state.searchIndex=null;state.searchHits=null;state.details.clear();state.rendered.clear();
  const loaded=await start();$('#chat-draft').value=draft;
  if(!loaded)throw Error('The archive was refreshed, but it could not be loaded yet. Please try again.');
  if(state.query){const run=++state.searchRun;await searchMessages(state.query,run)}
}
$('#refresh-sessions').addEventListener('click',async()=>{
  const button=$('#refresh-sessions'),status=$('#refresh-status');button.disabled=true;button.classList.add('refreshing');status.className='sr-only';status.textContent='Refreshing sessions…';
  try{await rebuildArchive();status.textContent='Sessions refreshed.'}
  catch(error){status.className='refresh-error';status.textContent='Could not refresh sessions: '+(error.message||'Please try again.')}
  finally{button.disabled=false;button.classList.remove('refreshing')}
});
function searchText(value){return String(value??'').toLowerCase().replace(/[`"“”]/g,'').replace(/\bsaved\b/g,'save').replace(/\s+/g,' ').trim()}
function matches(s){return state.searchHits===null||state.searchHits.has(s.id)||searchText(`${s.title} ${s.project} ${s.projectPath} ${s.worktree}`).includes(searchText(state.query))}
function accountMatches(s){const entries=s.desktopAccounts||[];if(state.account==='all')return true;if(state.account==='unidentified')return !entries.length;return entries.some(a=>a.account===state.account&&(state.workspace==='all'||a.organization===state.workspace))}
function visible(){return state.all.filter(s=>accountMatches(s)&&(state.project==='All projects'||s.project===state.project)&&(!state.query||matches(s)||(s.children||[]).some(matches)));}
async function loadAccounts(){
  try{
    const response=await fetch('/desktop-targets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sourceAccounts:[]})});
    if(!response.ok)throw Error();
    const info=await response.json();state.targets=info.targets;state.workspaceLabels=info.workspaceLabels||{};
    $('#account-filter-feedback').textContent='';
  }catch{state.targets=[];$('#account-filter-feedback').textContent='Account details unavailable. Refresh to try again.'}
  renderAccountFilters();
}
function renderAccountFilters(){
  const account=$('#account-filter'),workspace=$('#workspace-filter');
  const ids=[...new Set([...state.targets.map(t=>t.account),...state.all.flatMap(s=>(s.desktopAccounts||[]).map(a=>a.account))])];
  if(state.account!=='all'&&state.account!=='unidentified'&&!ids.includes(state.account))state.account='all';
  account.innerHTML='<option value="all">All accounts</option>'+ids.map(id=>`<option value="${esc(id)}">${esc(state.targets.find(t=>t.account===id)?.accountLabel||'Unnamed account …'+id.slice(-6))}</option>`).join('')+'<option value="unidentified">Unidentified</option>';
  account.value=state.account;
  const wrap=$('#workspace-filter-wrap');wrap.hidden=state.account==='all'||state.account==='unidentified';
  if(wrap.hidden){state.workspace='all';return}
  const entries=state.targets.filter(t=>t.account===state.account);
  for(const session of state.all)for(const a of session.desktopAccounts||[])if(a.account===state.account&&!entries.some(t=>t.organization===a.organization))entries.push({account:a.account,organization:a.organization,workspaceLabel:state.workspaceLabels[a.account+':'+a.organization]});
  if(state.workspace!=='all'&&!entries.some(t=>t.organization===state.workspace))state.workspace='all';
  workspace.innerHTML='<option value="all">All Claude workspaces</option>'+entries.map(t=>`<option value="${esc(t.organization)}">${esc(t.workspaceLabel||'Workspace …'+t.organization.slice(-6))}</option>`).join('');
  workspace.value=state.workspace;
  const target=entries.find(t=>t.organization===state.workspace);
  $('#workspace-rename').hidden=!target;
  $('#workspace-details').textContent=target?`${target.chatCount??'Unknown'} local Code entries${target.latestChatAt?' · Latest recorded '+formatDate(target.latestChatAt):''}${target.recentChatTitles?.length?' · '+target.recentChatTitles.join(', '):''}`:'Choose a workspace to see details or name it.';
  $('#workspace-form').hidden=true;$('#workspace-feedback').textContent='';
}
$('#account-filter').addEventListener('change',event=>{state.account=event.target.value;state.workspace='all';state.project='All projects';renderAccountFilters();draw()});
$('#workspace-filter').addEventListener('change',event=>{state.workspace=event.target.value;state.project='All projects';renderAccountFilters();draw()});
$('#workspace-rename').addEventListener('click',()=>{const target=state.targets.find(t=>t.account===state.account&&t.organization===state.workspace);$('#workspace-name').value=target?.workspaceLabel||'';$('#workspace-form').hidden=false;$('#workspace-name').focus()});
$('#workspace-cancel').addEventListener('click',()=>{$('#workspace-form').hidden=true;$('#workspace-feedback').textContent=''});
$('#workspace-form').addEventListener('submit',async event=>{
  event.preventDefault();const button=event.submitter;button.disabled=true;$('#workspace-feedback').textContent='Saving…';
  try{const response=await fetch('/workspace-label',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({account:state.account,organization:state.workspace,label:$('#workspace-name').value})});const result=await response.json();if(!response.ok)throw Error(result.error||'Could not save workspace name');await loadAccounts();$('#workspace-feedback').textContent='Workspace name saved.'}
  catch(error){$('#workspace-feedback').textContent=error.message||'Could not save workspace name.'}finally{button.disabled=false}
});
function childRows(session){return (session.children||[]).filter(matches).map(ch=>`<button class="tree-child" data-open="${esc(ch.id)}"><span class="child-mark">↳</span><span>${esc(ch.title||'Side task')}</span><small>${esc(ch.agentId||'agent')}</small></button>`).join('')}
function sessionNode(s){return `<details class="tree-session" ${s.children?.length?'open':''}><summary><span class="tree-caret">›</span><button class="tree-chat" data-open="${esc(s.id)}">${esc(s.title||'Untitled session')}</button><small>${s.messageCount||0}</small></summary>${s.children?.length?`<div class="tree-children">${childRows(s)}</div>`:''}</details>`}
function draw(){const selected=visible(),projects=[...new Set(state.all.map(s=>s.project||'Unknown project'))].sort();$('#projects').innerHTML=`<button class="project ${state.project==='All projects'?'active':''}" data-project="All projects">All projects <small>${state.all.filter(accountMatches).length}</small></button>`+projects.map(name=>{const rows=selected.filter(s=>s.project===name).sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||''));if(!rows.length)return '';const worktrees=[...new Set(rows.map(s=>s.worktree).filter(Boolean))];const main=rows.filter(s=>!s.worktree);return `<details class="tree-project" open><summary><span class="repo-icon">⌂</span><span class="repo-name">${esc(name)}</span><small>${rows.length}</small></summary><div class="tree-group">${main.map(sessionNode).join('')}${worktrees.map(w=>`<details class="tree-worktree"><summary><span class="tree-caret">›</span><span>${esc(w)}</span><small>${rows.filter(s=>s.worktree===w).length}</small></summary><div class="tree-group">${rows.filter(s=>s.worktree===w).map(sessionNode).join('')}</div></details>`).join('')}</div></details>`}).join('');$('#count').textContent=`${selected.length} CHATS`;$('#sessions').innerHTML=selected.length?[...selected].sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||'')).map(s=>`<article class="session" data-open="${esc(s.id)}"><div class="date">${formatDate(s.updatedAt)}</div><div><h2>${esc(s.title||'Untitled session')}</h2><p>${esc(s.project||'Unknown project')}${s.worktree?` · ${esc(s.worktree)}`:''} · ${s.messageCount||0} messages${new Set((s.desktopAccounts||[]).map(a=>a.account)).size>1?' · Listed in multiple accounts':''}</p></div><span class="arrow">↗</span></article>`).join(''):'<div class="empty">No matching conversations.</div>';document.querySelectorAll('[data-project]').forEach(b=>b.onclick=()=>{state.project=b.dataset.project;draw()});document.querySelectorAll('[data-open]').forEach(b=>b.onclick=e=>{e.preventDefault();e.stopPropagation();navigate(b.dataset.open)});}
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
function route(){$('#open-browser').href=location.href;const id=new URLSearchParams(location.search).get('session');if(id)return open(id);else showList()}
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
function desktopAvailability(session){
  const accounts=session.desktopAccounts||[];
  if(!accounts.length)return 'No matching Claude Desktop chat index was found. This does not prove the chat is unavailable.';
  return `Listed in Claude Desktop for ${accounts.length} account and organization ${accounts.length===1?'entry':'entries'}. Account names are confirmed in the sharing dialog.`;
}
function handoffButton(label, action){const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=action;return button}
function handoffDialog(id,target,session){
  const dialog=$('#handoff-dialog'),body=$('#handoff-body'),actions=$('#handoff-actions');
  const reset=(message)=>{body.replaceChildren();actions.replaceChildren();const p=document.createElement('p');p.textContent=message;body.append(p)};
  const close=()=>dialog.close();
  async function prepare(){
    reset('Preparing a private local handoff…');
    try{
      const response=await fetch('/handoff',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:id})});
      const result=await response.json();if(!response.ok)throw Error(result.error||'Handoff failed');
      const title=`${session.title || 'Untitled session'} (one-session)`;
      const prompt=`Please continue my earlier conversation. If you can name this new chat, call it ${JSON.stringify(title)}; otherwise ask me to rename it. Read ${result.path}/README.md and recent.md first. ${$('#chat-draft').value.trim()?`My next request: ${$('#chat-draft').value.trim()}\n\n`:'Ask what I want to do next. '}Inspect the project before acting. Use targeted searches and short excerpts from transcript.json only as needed to conserve tokens.`;
      reset(`Handoff ready in ${result.path}. Open ${target} with this prompt, or copy it:`);
      const box=document.createElement('textarea');box.readOnly=true;box.value=prompt;box.setAttribute('aria-label','Handoff prompt');body.append(box);
      const feedback=document.createElement('p');feedback.setAttribute('role','status');body.append(feedback);
      if(target==='Claude Code'||target==='Codex'){const link=document.createElement('a');link.href=(target==='Codex'?'codex://new?prompt=':'claude://code/new?q=')+encodeURIComponent(prompt);link.textContent=`Open ${target}`;actions.append(link)}
      actions.append(handoffButton('Copy prompt',async()=>{try{await navigator.clipboard.writeText(prompt);feedback.textContent='Copied. Paste it into your new conversation.'}catch{box.focus();box.select();feedback.textContent='Select and copy the prompt above.'}}),handoffButton('Done',close));
    }catch(error){reset(`Could not prepare the handoff: ${error.message}. Start the local handoff companion with python3 handoff_server.py in the archive folder, then try again.`);actions.append(handoffButton('Close',close))}
  }
  if(target==='Claude Code'){
    reset(desktopAvailability(session)+' If the original conversation is available in your signed-in Claude account, continue there.');
    actions.append(handoffButton('Yes, continue existing chat',()=>{reset('Open the original conversation in the Claude Code sidebar and continue there. If it is not available in the current account, create a new handoff instead.');actions.append(handoffButton('Create a new handoff',prepare),handoffButton('Close',close))}),handoffButton('Create a new handoff',prepare),handoffButton('Cancel',close));
  }else{reset(`Prepare this conversation for ${target}?`);actions.append(handoffButton('Prepare handoff',prepare),handoffButton('Cancel',close))}
  dialog.showModal();
}
async function shareClaude(id,session){
  const dialog=$('#handoff-dialog'),body=$('#handoff-body'),actions=$('#handoff-actions');
  const reset=message=>{body.replaceChildren();actions.replaceChildren();const p=document.createElement('p');p.textContent=message;body.append(p)};
  const close=()=>dialog.close();
  const call=async(path,data)=>{const r=await fetch(`/${path}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await r.json();if(!r.ok)throw Error(result.error||'Request failed');return result};
  const failure=error=>{reset(error.message);actions.append(handoffButton('Close',close))};
  reset('Loading Claude Desktop account folders…');dialog.showModal();
  try{
    const sourceAccounts=[...new Set((session.desktopAccounts||[]).map(a=>a.account))],sourceWorkspaces=new Set((session.desktopAccounts||[]).map(a=>a.organization));
    const load=()=>call('desktop-targets',{sourceAccounts});
    const identify=async info=>{
      if(!info.canIdentifyCurrent){reset('Open Claude Desktop and sign in to name your account.');actions.append(handoffButton('Try again',async()=>{try{await show(await load())}catch(e){failure(e)}}),handoffButton('Close',close));return}
      reset('Name this currently logged-in account.');
      const label=document.createElement('input');label.type='text';label.maxLength=80;label.autocomplete='off';label.placeholder='Email or friendly name';label.setAttribute('aria-label','Claude account email or friendly name');body.append(label);
      const confirm=document.createElement('label'),check=document.createElement('input');check.type='checkbox';confirm.append(check,document.createTextNode(' I have signed into the account I want to identify'));body.append(confirm);
      const feedback=document.createElement('p');feedback.setAttribute('role','status');body.append(feedback);
      actions.append(handoffButton('Save account name',async()=>{if(!label.value.trim()||!check.checked){feedback.textContent='Enter a name and confirm the account in Claude Desktop.';return}try{const result=await call('desktop-account-label',{label:label.value.trim()});reset(`✓ ${result.label} identified`);const hint=document.createElement('p');hint.textContent='To name another account, sign out of Claude Desktop and sign in to the other account.';body.append(hint);actions.append(handoffButton('Continue',async()=>{try{await show(await load())}catch(e){failure(e)}}),handoffButton('Close',close))}catch(e){feedback.textContent=e.message}}),handoffButton('Cancel',close));
    };
    const show=async info=>{
      if(!info.currentAccountKnown){await identify(info);return}
      if(!info.sourceAccountsKnown){
        reset(info.currentAccountIsSource?'This chat is listed under the Claude account you are signed into, but that account has not been named yet. Identify it before sharing.':'This chat is listed under an unnamed Claude account. Sign into each account you want to use and give it a friendly name; then One Session can show which named account contains this chat. Unknown accounts stay hidden.');
        if(info.currentAccountIsSource&&info.canIdentifyCurrent)actions.append(handoffButton('Identify this account',()=>identify(info)));
        actions.append(handoffButton('Cancel',close));return;
      }
      const sourceSet=new Set(sourceAccounts),destinations=info.targets;
      if(!destinations.length){reset(`✓ ${info.currentAccountLabel} identified. To add another account, sign out of Claude Desktop and sign in to the other account. Then return here to name it.`);actions.append(handoffButton('Try again',async()=>{try{await show(await load())}catch(e){failure(e)}}),handoffButton('Close',close));return}
      const sourceName=info.sourceAccountLabels.join(', '),accounts=[...new Map(destinations.map(t=>[t.account,t.accountLabel])).entries()];
      reset(`This chat is listed under ${sourceName}. Choose an account to continue.`);
      const select=document.createElement('select');select.setAttribute('aria-label','Destination Claude account');
      const placeholder=document.createElement('option');placeholder.textContent='Select an account…';placeholder.value='';select.append(placeholder);
      accounts.forEach(([account,label])=>{const option=document.createElement('option');option.value=account;option.textContent=label+(sourceSet.has(account)?' · already has this chat':'');select.append(option)});body.append(select);
      const workspace=document.createElement('select');workspace.setAttribute('aria-label','Destination workspace');workspace.hidden=true;body.append(workspace);
      const feedback=document.createElement('p');feedback.setAttribute('role','status');body.append(feedback);
      actions.append(handoffButton('Cancel',close));
      select.onchange=()=>{
        feedback.textContent='';workspace.replaceChildren();workspace.hidden=true;
        if(!select.value)return;
        const choices=destinations.filter(t=>t.account===select.value).sort((a,b)=>(b.folderUpdatedAt||'').localeCompare(a.folderUpdatedAt||''));
        if(choices.length===1){preview(choices[0]);return}
        const prompt=document.createElement('option');prompt.value='';prompt.textContent='Select a workspace…';workspace.append(prompt);
        choices.forEach(t=>{const option=document.createElement('option');option.value=t.organization;option.textContent=`${t.workspaceLabel||'Workspace …'+t.organization.slice(-6)} · ${t.chatCount??'?'} local chats${t.latestChatAt?' · latest chat '+formatDate(t.latestChatAt):' · no dated chat'}${t.recentChatTitles?.length?' · '+t.recentChatTitles.join(', '):''}${sourceWorkspaces.has(t.organization)?' · same ID as source chat':''}`;workspace.append(option)});
        workspace.hidden=false;feedback.textContent='These are Claude Desktop Code session folders. Chat counts and recent titles are clues; they do not confirm which workspace is active.';
      };
      workspace.onchange=()=>{const target=destinations.find(t=>t.account===select.value&&t.organization===workspace.value);if(target)preview(target)};
      const preview=async target=>{
        const request={sessionId:id,account:target.account,organization:target.organization};
        feedback.textContent='Loading preview…';
        try{
          const result=await call('desktop-preview',request);
          reset(`Share “${result.title}” with ${target.accountLabel} (workspace …${target.organization.slice(-6)})?`);
          const share=handoffButton('Share',async()=>{share.disabled=true;try{await call('desktop-copy',request);reset(`Shared with ${target.accountLabel}. If you don’t see the chat, restart Claude Desktop and check the selected workspace.`);body.firstElementChild.classList.add('share-success');body.firstElementChild.setAttribute('role','status');actions.append(handoffButton('Done',close))}catch(e){failure(e)}});actions.append(share);
          actions.append(handoffButton('Cancel',close));
        }catch(e){feedback.textContent=e.message}
      };
    };
    await show(await load());
  }catch(e){failure(e)}
}
async function open(id){
  const run=++state.openRun;
  try{
    let cached=state.rendered.get(id);
    if(!cached){
      const s=await detail(id);if(run!==state.openRun)return;
      const groups=[];
      const html=`<button id="back" class="back">← All conversations</button><h1>${esc(s.title)}</h1><div class="reader-meta">${esc(s.projectPath||s.project)}${s.worktree?` · ${esc(s.worktree)}`:''} · last used ${formatDate(s.updatedAt)}</div>${(s.messages||[]).filter(m=>m.text||(m.role==='assistant'&&m.work?.some(w=>w.kind==='assistant_update'||w.kind==='tool_use'))).map((m,i)=>`<article id="message-${esc(m.id||i)}" class="message ${m.role==='user'?'human-message':'claude-message'}"><div class="role">${m.role==='user'?'YOU · INPUT':'CLAUDE'} <a class="permalink" href="?session=${encodeURIComponent(id)}#message-${esc(m.id||i)}" aria-label="Link to message">#</a></div><div class="message-content">${m.role==='user'?renderInput(m.text):`${renderWork(m.work,groups)}${m.text?`<div class="message-body">${renderText(m.text)}</div>`:''}`}</div></article>`).join('')}`;
      cached=keepRecent(state.rendered,id,{html,groups,session:s},3);
    }else keepRecent(state.rendered,id,cached,3);
    if(run!==state.openRun)return;
    $('#conversation').innerHTML=cached.html;
    document.querySelectorAll('#conversation .assistant-work').forEach(el=>el.addEventListener('toggle',()=>{if(el.open&&!el.dataset.loaded){el.querySelector('.work-list').innerHTML=cached.groups[Number(el.dataset.work)].map(t=>`<details class="tool"><summary>${esc(t.name||t.kind)}</summary><pre>${renderPlain(t.content)}</pre></details>`).join('');el.dataset.loaded='1'}}));
    $('#sessions').classList.add('hidden');$('#reader').classList.remove('hidden');document.querySelector('.layout').appendChild($('#reader'));$('#chat-scroll').scrollTop=0;$('#chat-draft').value='';document.querySelectorAll('[data-open]').forEach(el=>el.classList.toggle('selected',el.dataset.open===id));$('#back').onclick=close;$('#reader [data-share-claude]').onclick=()=>shareClaude(id,cached.session);document.querySelectorAll('[data-handoff]').forEach(button=>button.onclick=()=>handoffDialog(id,button.dataset.handoff,cached.session));document.querySelectorAll('#conversation .message').forEach(article=>{article.querySelectorAll('.message-body h1,.message-body h2,.message-body h3,.message-body h4').forEach((heading,i)=>{heading.id=`${article.id}-section-${i+1}`;heading.insertAdjacentHTML('beforeend',` <a class="permalink" href="?session=${encodeURIComponent(id)}#${heading.id}" aria-label="Link to section">#</a>`)});});if(location.hash)scrollToAnchor();else if(state.query)highlightSearch()
  }catch{if(run===state.openRun)$('#count').textContent='SESSION FILE MISSING'}
}
$('#search').addEventListener('input',e=>{state.query=e.target.value.trim().toLowerCase();state.searchHits=null;const run=++state.searchRun;clearTimeout(state.searchTimer);draw();if(state.query)state.searchTimer=setTimeout(()=>searchMessages(state.query,run),150);else document.querySelectorAll('.search-match').forEach(el=>el.classList.remove('search-match'))});start();

$('#scroll-bottom').onclick=()=>$('#chat-scroll').scrollTo({top:$('#chat-scroll').scrollHeight,behavior:'smooth'});

// Claude Desktop exposes a last-known account ID, which is not proof of an active login.
async function refreshCurrentAccount(){
  const button=document.getElementById('current-account'), name=document.getElementById('current-account-name');
  try{
    const response=await fetch('/desktop-targets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sourceAccounts:[]})});
    if(!response.ok)throw new Error('Account status unavailable');
    const info=await response.json();
    name.textContent=info.currentAccountLabel || 'Unnamed account';
    button.title=info.claudeRunning ? 'Click to name or update this account. Confirm it in Claude Desktop.' : 'Claude Desktop is closed. Open it to name this account.';
  }catch(error){name.textContent='Helper unavailable';button.title='Start the One Session handoff helper to see the account.'}
}
const accountDialog=document.getElementById('account-dialog'), accountForm=document.getElementById('account-form');
const accountInput=document.getElementById('account-label'), accountFeedback=document.getElementById('account-feedback');
document.getElementById('current-account').addEventListener('click',async()=>{
  accountForm.reset(); accountFeedback.textContent=''; document.getElementById('account-edit').hidden=true;
  document.getElementById('account-dialog-current').hidden=false; document.getElementById('account-rename').hidden=false; document.getElementById('account-rename').disabled=true;
  document.getElementById('account-dialog-current').textContent='Checking…';
  document.getElementById('account-save').disabled=true;
  accountDialog.showModal();
  try{
    const response=await fetch('/desktop-targets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sourceAccounts:[]})});
    if(!response.ok)throw new Error('Account status unavailable. Make sure the local helper is running.');
    const info=await response.json();
    document.getElementById('account-dialog-current').textContent=info.currentAccountLabel || 'Unnamed account';
    accountInput.value=info.currentAccountLabel || '';
    document.getElementById('account-rename').disabled=!info.canIdentifyCurrent;
    if(!info.canIdentifyCurrent)accountFeedback.textContent='Open Claude Desktop and sign in before saving an account name.';
  }catch(error){document.getElementById('account-dialog-current').textContent='Unavailable';accountFeedback.textContent=error.message}
});
document.getElementById('account-close').onclick=()=>accountDialog.close();
document.getElementById('account-rename').onclick=()=>{document.getElementById('account-save').disabled=false;document.getElementById('account-dialog-current').hidden=true;document.getElementById('account-rename').hidden=true;document.getElementById('account-edit').hidden=false;accountInput.focus()};
document.getElementById('account-cancel').onclick=()=>accountDialog.close();
accountForm.addEventListener('submit',async event=>{
  event.preventDefault();
  const save=document.getElementById('account-save'); save.disabled=true; accountFeedback.textContent='Saving…';
  try{
    const response=await fetch('/desktop-account-label',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({label:accountInput.value.trim()})});
    const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not save account name');
    await refreshCurrentAccount(); await loadAccounts(); accountDialog.close();
  }catch(error){accountFeedback.textContent=error.message; save.disabled=false}
});
refreshCurrentAccount();
setInterval(refreshCurrentAccount,5000);
