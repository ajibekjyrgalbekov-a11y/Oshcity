"""Additional projects: allowlisted public unit fields only, no customer data."""
import json
from pathlib import Path

# Plain Алтай (object 41) is no longer sold on this site. The id stays excluded
# even if it is put back into project-terms.json.
REMOVED_PROJECTS = {'41'}

SCRAPE = r"""async ({project, seed, sector}) => {
  const rows = new Map();
  let matched=0,withdrawn=0,form=false;
  for (let r=1;r<=3;r++) {
    let response;
    try { response = await fetch(`${seed}?fname=&fstatus=1&fcurator=0&fetaj=0&froom=${r}&blokradio=1`); }
    catch (e) { return {ok:false, error:'fetch', rows:[], matched, withdrawn, form, login:false}; }
    if (!response.ok) return {ok:false, status:response.status, rows:[], matched, withdrawn, form, login:false};
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (doc.querySelector('input[name="password"]')) return {ok:false, login:true, rows:[], matched, withdrawn, form};
    if (doc.querySelector('input[name="fname"], select[name="fstatus"], input[name="froom"]')) form = true;
    const text=doc.body.textContent.replace(/\s+/g,' ');
    const matches=[...text.matchAll(/([\d/\\-]+)-б,\s*(\d+)-под,\s*(-?\d+)-этаж,\s*(\d+)-кв,\s*\(?\s*([\d.]+)\s*м(?:2|²)\)?/g)];
    matched+=matches.length;
    for (let i=0;i<matches.length;i++) {
      const m=matches[i];
      if (!m || +m[3]<=0) continue;
      const status=text.slice(m.index+m[0].length,Math.min(matches[i+1]?.index||text.length,m.index+m[0].length+300));
      if (/Квартира снята с продажи|Квартира продана|Забронировано/i.test(status)) {withdrawn++;continue;}
      const b=m[1].replace('\\','/');
      const a={project,sector,b,p:+m[2],f:+m[3],n:+m[4],a:+m[5],r};
      if (!(a.a>0)) throw Error('Invalid area');
      a.id=[project,sector||0,b.replace('/','_'),a.p,a.f,a.n].join('-');
      rows.set(a.id,a);
    }
  }
  return {ok:true, rows:[...rows.values()], matched, withdrawn, form, login:false};
}"""

def fetch_failed(result):
    """A read failed when login, HTTP, or a page with no apartment cards came back.

    Cards that are present but sold, booked, or withdrawn are a real empty
    list. A search page that still has its filter form and simply lists no
    cards is a real empty list too. A blank or garbled body is not.
    """
    if not isinstance(result, dict) or result.get('ok') is False or result.get('login'):
        return True
    if not result.get('matched') and not result.get('form'):
        return True
    return False


def active_projects(terms):
    excluded={str(x) for x in terms.get('excludedProjectIds') or []} | REMOVED_PROJECTS
    return {pid: meta for pid, meta in terms['projects'].items() if str(pid) not in excluded}


def keep_or_replace(previous, project, fetched, failed):
    """The database list replaces the published one, including a drop to zero.

    A failed read keeps that project's previous apartments. Removed projects
    are never kept.
    """
    if str(project) in REMOVED_PROJECTS:
        return []
    if failed:
        return [a for a in previous if a.get('project')==project]
    return list(fetched)


def _read_project(page, project):
    """Return (free rows, failed, reason). A short or empty free list is not a failure."""
    url=f'https://dbbase.kutstroy.kg/object/{project}'
    page.goto(url,wait_until='networkidle',timeout=60000)
    if '/login' in page.url:
        return [], True, 'login expired'
    links=page.locator(f'a[href*="/object/{project}/"]').evaluate_all("els => els.map(e=>({href:e.getAttribute('href'),text:e.textContent.trim()}))")
    blocks={x['text']:x['href'] for x in links if x['text'].replace('/','').isdigit()}
    if not blocks:
        return [], True, 'no residential blocks on the page'
    seed=next(iter(blocks.values())).split('?')[0]
    page.goto('https://dbbase.kutstroy.kg'+seed if seed.startswith('/') else seed,wait_until='networkidle',timeout=60000)
    if '/login' in page.url:
        return [], True, 'login expired'
    result=page.evaluate(SCRAPE,dict(project=project,seed=seed,sector=None))
    if fetch_failed(result):
        if result.get('login'):
            reason='login expired'
        elif result.get('ok') is False:
            reason=f"HTTP {result.get('status') or result.get('error') or 'error'}"
        else:
            reason='no apartment cards in the response'
        return [], True, reason
    retained=[a for a in result['rows'] if a['b'] in blocks]
    print(f'::notice::Project {project}: matched={result["matched"]}, withdrawn={result["withdrawn"]}, retained={len(retained)}',flush=True)
    return retained, False, ''


def export_projects(page, root, updated):
    root=Path(root)
    terms=json.loads((root/'export/project-terms.json').read_text(encoding='utf-8'))
    active=active_projects(terms)
    output=root/'site/data/projects.json'
    previous=json.loads(output.read_text(encoding='utf-8')) if output.exists() else {}
    previous_rows=[a for a in previous.get('apartments',[]) if str(a.get('project')) in active]
    all_rows=[]
    for project, meta in active.items():
        try:
            fetched, failed, reason=_read_project(page, project)
        except Exception as exc:
            fetched, failed, reason=[], True, f'{type(exc).__name__}: {exc}'
        if failed:
            kept=keep_or_replace(previous_rows, project, fetched, True)
            print(f'::warning::Project {project} ({meta.get("name")}): {reason}; kept {len(kept)} previous apartments',flush=True)
            all_rows.extend(kept)
        else:
            all_rows.extend(keep_or_replace(previous_rows, project, fetched, False))
    output.write_text(json.dumps(dict(updated=updated,usdRate=terms['usdRate'],projects=active,apartments=all_rows),ensure_ascii=False,separators=(',',':')),encoding='utf-8')
